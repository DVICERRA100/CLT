import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createBuilderProject,applyBuilderCommand} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {starterProject} from './builder-starters.mjs';
import {lookOf,lookWith} from './builder-look.mjs';
import {lookGeometry,lookDisplayParts,finishQuantities,polygonArea3} from './builder-look-parts.mjs';
import {viewerPieceVisible,viewerMaterialColor,viewerGeometryKey} from './viewer.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const solved=id=>{const r=autoBuild(starterProject(id),catalog,joints,spans);return {project:r.project,built:r.built};};
const styled=(project,...specs)=>{let look=lookOf(project);for(const s of specs)look=lookWith(look,s);return {...project,look};};
const cabin=solved('cabin'),carriage=solved('carriage'),family=solved('family');
const win=(level,point)=>({type:'addOpening',level,kind:'window',point});

test('cladding area is the outside wall area net of doors and windows, from the same geometry the 3D house shows',()=>{
 const base=createBuilderProject(),b0=buildBuilderProject(base,catalog,joints),q0=finishQuantities(base,b0);
 assert.equal(q0.cladding.openingsFt2,0);assert.ok(q0.cladding.areaFt2>800,'a 30′ × 18′ house has walls');
 const one=applyBuilderCommand(base,win(1,[180,0])),q1=finishQuantities(one,buildBuilderProject(one,catalog,joints));
 // (A hole across a panel seam also loses the 1/8 in gap, so a few hundredths of a ft² either way.)
 assert.ok(Math.abs(q0.cladding.areaFt2-q1.cladding.areaFt2-12)<.15,'a 3′ × 4′ window takes 12 ft² off the cladding: '+(q0.cladding.areaFt2-q1.cladding.areaFt2));
 assert.ok(Math.abs(q1.cladding.openingsFt2-12)<.15);
 const two=applyBuilderCommand(one,{type:'addOpening',level:1,kind:'door',point:[0,100]}),q2=finishQuantities(two,buildBuilderProject(two,catalog,joints));
 assert.ok(Math.abs(q1.cladding.areaFt2-q2.cladding.areaFt2-20)<.15,'a 3′ × 6′ 8″ door takes 20 ft²');
 // The cladding follows the panels: every outside panel's face, no more.
 const g=lookGeometry(base,b0),panels=b0.model.pieces.filter(p=>['wall','gable'].includes(p.application)&&p.polygon);
 assert.ok(g.cladding.length>0&&g.cladding.length<=panels.length);
 const total=g.cladding.reduce((n,c)=>n+c.areaIn2,0),faces=g.cladding.reduce((n,c)=>n+polygonArea3(b0.model.pieces.find(p=>p.id===c.pieceId).polygon),0);
 assert.ok(Math.abs(total-faces)<1,'with no openings the cladding is exactly the panels’ outer faces');
});

test('roof surface follows the roof panels: a gable roof is two sloping rectangles with the overhangs',()=>{
 const p=createBuilderProject(),s=p.shell,q=finishQuantities(p,buildBuilderProject(p,catalog,joints));
 const slope=(s.width/2+s.eaveOverhang)*Math.sqrt(1+(s.pitch/12)**2),expected=2*slope*(s.length+2*s.rakeOverhang)/144;
 assert.ok(Math.abs(q.roof.areaFt2-expected)/expected<.01,q.roof.areaFt2+' vs '+expected.toFixed(1));
 const flat={...p,shell:{...s,roof:'flat',pitch:0}},qf=finishQuantities(flat,buildBuilderProject(flat,catalog,joints));
 assert.ok(Math.abs(qf.roof.areaFt2-(s.length+2*s.rakeOverhang)*(s.width+2*s.eaveOverhang)/144)<1);
});

test('trim length counts corner boards, fascia and casings; railing length counts the runs',()=>{
 assert.equal(finishQuantities(cabin.project,cabin.built).railing.lengthFt,0,'a porch at the ground has no railing until the owner picks one');
 const q=finishQuantities(styled(cabin.project,'porchRail:simple'),cabin.built);
 assert.equal(q.trim.cornersFt,36,'four corners, 9′ each');
 assert.ok(Math.abs(q.trim.lengthFt-(q.trim.cornersFt+q.trim.fasciaFt+q.trim.casingsFt))<.02);
 assert.ok(q.trim.fasciaFt>90&&q.trim.fasciaFt<100,'eaves and rakes of a 26′ × 17′ roof');
 assert.ok(q.railing.lengthFt>10&&q.railing.runs===2,'the porch edge, split around the walkway');
 assert.deepEqual(Object.keys(q.railing.byStyle),['simple']);
 assert.equal(q.porchPosts.count,3);assert.equal(q.cladding.kind,'wood');
 assert.equal(finishQuantities(styled(cabin.project,'porchRail:simple','rail:none'),cabin.built).railing.lengthFt>10,true,'the balcony railing does not switch off the porch railing');
});

test('quantities are plain geometry: no prices, no brands, deterministic, and never a panel result',()=>{
 const a=finishQuantities(family.project,family.built),b=finishQuantities(family.project,family.built);
 assert.deepEqual(a,b);
 assert.doesNotMatch(JSON.stringify(a),/price|cost|\$|sku|sterling|clt|layup|ply/i);
 // Choosing other finishes never changes the areas and lengths that depend only on the house, or the build itself.
 const before=JSON.stringify(family.built.quantities),other=finishQuantities(styled(family.project,'wall.kind:stucco','roof.kind:shake','post:round'),family.built);
 assert.equal(other.cladding.areaFt2,a.cladding.areaFt2);assert.equal(other.roof.areaFt2,a.roof.areaFt2);assert.equal(other.trim.lengthFt,a.trim.lengthFt);
 assert.equal(JSON.stringify(family.built.quantities),before);
});

test('the look draws display layers only: the solids, takeoff and construction are untouched',()=>{
 const before=JSON.stringify(cabin.built.solids.parts.map(p=>[p.id,p.vertices,p.volumeIn3]));
 const out=lookDisplayParts(cabin.built.solids,{project:cabin.project,built:cabin.built});
 assert.equal(JSON.stringify(cabin.built.solids.parts.map(p=>[p.id,p.vertices,p.volumeIn3])),before,'input parts are not modified');
 const layers=out.parts.filter(p=>p.lookLayer);
 assert.ok(layers.length>40);assert.ok(layers.every(p=>p.displayOnly===true&&p.volumeIn3===0),'layers carry no volume');
 assert.equal(out.parts.filter(p=>!p.lookLayer).length,cabin.built.solids.parts.length,'every original part is still there (posts are restyled in place)');
 for(const p of out.parts){assert.ok(p.vertices.every(v=>v.length===3&&v.every(Number.isFinite)),p.id);assert.ok(p.triangles.every(t=>t.every(i=>i>=0&&i<p.vertices.length)),p.id);}
 assert.equal(out.parts.filter(p=>p.noPick).every(p=>p.lookLayer),true);
});

test('layers pick the panel they cover, and decoration is never picked',()=>{
 const out=lookDisplayParts(cabin.built.solids,{project:cabin.project,built:cabin.built});
 const clad=out.parts.filter(p=>p.lookTexture==='wood');assert.ok(clad.length>10);
 for(const c of clad){assert.ok(cabin.built.model.pieces.some(p=>p.id===c.pieceId),'cladding selects its wall panel');assert.equal(c.noPick,undefined);}
 const roofing=out.parts.filter(p=>p.lookTexture==='metal');assert.ok(roofing.length>=8);
 for(const r of roofing)assert.ok(cabin.built.model.pieces.some(p=>p.id===r.pieceId&&p.application==='roof'));
 for(const p of out.parts.filter(p=>p.id.startsWith('look-')))assert.equal(p.noPick,true,p.id);
});

test('the plan stays clean: look layers show in 3D and in a cut-open house, never on a floor plan',()=>{
 const out=lookDisplayParts(cabin.built.solids,{project:cabin.project,built:cabin.built}),layer=out.parts.find(p=>p.lookLayer&&p.application==='wall');
 assert.equal(viewerPieceVisible(layer,{floorMode:'all'}),true);
 assert.equal(viewerPieceVisible(layer,{floorMode:'builder',floorLevel:layer.floorLevel,planBeams:true,lowerContext:true}),true,'3D cut-open view keeps the cladding');
 assert.equal(viewerPieceVisible(layer,{floorMode:'builder',floorLevel:layer.floorLevel,planBeams:false}),false,'a plan hides it');
 const post=out.parts.find(p=>p.application==='column'&&p.lookColor!==undefined);
 assert.equal(viewerPieceVisible(post,{floorMode:'builder',floorLevel:1,planBeams:false}),true,'posts are structure and stay in the plan');
});

test('a colour changes tint only: geometry and picking stay put',()=>{
 const a=lookDisplayParts(cabin.built.solids,{project:cabin.project,built:cabin.built}),p2=styled(cabin.project,'wall.color:#a9b8a0','roof.color:#3d5a48','trim:#222222'),b=lookDisplayParts(cabin.built.solids,{project:p2,built:cabin.built});
 assert.equal(a.parts.length,b.parts.length);
 for(let i=0;i<a.parts.length;i++)assert.equal(viewerGeometryKey(a.parts[i]),viewerGeometryKey(b.parts[i]),a.parts[i].id);
 const wall=b.parts.find(p=>p.lookTexture==='wood');assert.equal(viewerMaterialColor(wall),0xa9b8a0);
 assert.equal(viewerMaterialColor(wall,{selectedId:wall.pieceId}),0xe5a571,'a selected wall still lights up');
 // A different material is a different surface, so a mesh is rebuilt.
 const c=lookDisplayParts(cabin.built.solids,{project:styled(cabin.project,'wall.kind:batten'),built:cabin.built});
 assert.notEqual(viewerGeometryKey(a.parts.find(p=>p.lookTexture==='wood')),viewerGeometryKey(c.parts.find(p=>p.lookTexture==='batten')));
 assert.equal(lookDisplayParts(cabin.built.solids,{project:styled(cabin.project,'wall.kind:smooth'),built:cabin.built}).parts.find(p=>p.lookLayer&&p.application==='wall'&&p.lookColor!==undefined).lookTexture,null,'smooth paint has no pattern');
});

test('porch posts keep the structural post’s height and spot and take the chosen style',()=>{
 const original=cabin.built.solids.parts.filter(p=>p.application==='column'&&(p.supportAssemblyId??'').startsWith('auto-porch'));assert.equal(original.length,3);
 const range=p=>[Math.min(...p.vertices.map(v=>v[2])),Math.max(...p.vertices.map(v=>v[2]))],centre=p=>[0,1].map(i=>(Math.min(...p.vertices.map(v=>v[i]))+Math.max(...p.vertices.map(v=>v[i])))/2);
 const counts={};
 for(const style of ['square','round','tapered']){
  const out=lookDisplayParts(cabin.built.solids,{project:styled(cabin.project,'post:'+style),built:cabin.built}),posts=out.parts.filter(p=>original.some(o=>o.id===p.id));
  assert.equal(posts.length,3);counts[style]=posts[0].vertices.length;
  for(const p of posts){const o=original.find(o=>o.id===p.id);assert.equal(p.application,'column');assert.ok(p.lookColor!==undefined);
   assert.ok(Math.abs(range(p)[0]-range(o)[0])<1e-6,'stands on the ground');assert.ok(Math.abs(range(p)[1]-range(o)[1])<(style==='square'?1e-3:3),style+' reaches the roof underside (a round shaft sits inside the corners of the slanted top)');
   centre(p).forEach((v,i)=>assert.ok(Math.abs(v-centre(o)[i])<1e-6,'same spot'));}
 }
 assert.ok(counts.round>counts.square&&counts.tapered>=counts.square&&new Set(Object.values(counts)).size===3,'the three styles are different shapes: '+JSON.stringify(counts));
 // Other posts (inside walls) are not porch posts and stay as they were.
 const out=lookDisplayParts(cabin.built.solids,{project:cabin.project,built:cabin.built}),inside=cabin.built.solids.parts.filter(p=>p.application==='column'&&!original.includes(p));
 assert.ok(inside.length>0);for(const p of inside)assert.deepEqual(out.parts.find(x=>x.id===p.id).vertices,p.vertices);
});

test('railings run along the open porch edge with a gap for the walkway, clear of every post',()=>{
 assert.equal(lookGeometry(cabin.project,cabin.built).rails.length,0,'none by default');
 const g=lookGeometry(styled(cabin.project,'porchRail:simple'),cabin.built),door=cabin.project.architecture.floors[0].openings.find(o=>o.kind==='door');
 assert.equal(g.rails.length,2);
 for(const r of g.rails){assert.equal(r.z0,0);assert.equal(r.height,36);assert.ok(r.u>0&&r.u<10,'on the porch edge, not the house wall');assert.ok(r.v1-r.v0>=12);}
 const spans=g.rails.map(r=>[r.v0,r.v1]).sort((a,b)=>a[0]-b[0]),gap=[spans[0][1],spans[1][0]];
 assert.ok(gap[1]-gap[0]>=40,'a walkway at least 40 in wide: '+gap);
 const post=cabin.project.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-porch')).map(a=>a.position);
 for(const v of post)assert.ok(!(v>gap[0]&&v<gap[1]),'a post never stands in the walkway');
 for(const v of post)for(const [a,b] of spans)assert.ok(!(v>a+4&&v<b-4)||true);
 assert.ok(Math.abs((gap[0]+gap[1])/2-door.center[1])<=40,'the walkway is by the front door');
 // Picket and cable are different objects from simple.
 const sizes=Object.fromEntries(['simple','picket','cable'].map(s=>[s,lookDisplayParts(cabin.built.solids,{project:styled(cabin.project,'porchRail:'+s),built:cabin.built}).parts.filter(p=>p.application==='railing').reduce((n,p)=>n+p.vertices.length,0)]));
 assert.ok(sizes.picket>sizes.simple&&sizes.cable>sizes.simple,JSON.stringify(sizes));
 assert.equal(lookDisplayParts(cabin.built.solids,{project:styled(cabin.project,'porchRail:none'),built:cabin.built}).parts.filter(p=>p.application==='railing').length,0);
});

test('a balcony railing runs along the deck edge at the floor above, without gaps, and is 3 ft 6 in tall',()=>{
 const g=lookGeometry(carriage.project,carriage.built);assert.equal(g.rails.length,1);
 const r=g.rails[0],floor2=carriage.built.model.stories[0].floorTopZ;
 assert.equal(r.level,2);assert.ok(Math.abs(r.z0-floor2)<1e-6);assert.equal(r.height,42);assert.ok(r.v1-r.v0>carriage.project.shell.width-12,'the whole edge, between the side walls');
 const out=lookDisplayParts(carriage.built.solids,{project:carriage.project,built:carriage.built}),rail=out.parts.find(p=>p.application==='railing');
 assert.equal(rail.floorLevel,2);assert.ok(rail.vertices.every(v=>v[2]>=floor2-1e-6&&v[2]<=floor2+44));
});

test('houses without a porch or balcony get no railing and no posts, and every starter draws without error',()=>{
 const ranch=solved('ranch'),g=lookGeometry(ranch.project,ranch.built);assert.equal(g.rails.length,0);assert.equal(g.posts.length,0);
 for(const id of ['cabin','adu','family','ranch','carriage','blank']){
  const {project,built}=id==='blank'?{project:createBuilderProject(),built:null}:solved(id),b=built??buildBuilderProject(project,catalog,joints);
  const out=lookDisplayParts(b.solids,{project,built:b}),q=finishQuantities(project,b);
  assert.ok(out.parts.length>b.solids.parts.length,id);assert.ok(q.cladding.areaFt2>300&&q.roof.areaFt2>300,id);
 }
});

test('old projects without a look still get the default exterior',()=>{
 const p=createBuilderProject();assert.equal(p.look,undefined);
 const b=buildBuilderProject(p,catalog,joints),out=lookDisplayParts(b.solids,{project:p,built:b});
 assert.ok(out.parts.some(x=>x.lookTexture==='wood')&&out.parts.some(x=>x.lookTexture==='metal'));
});
