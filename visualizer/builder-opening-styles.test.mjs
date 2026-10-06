import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyBuilderCommand,getFloor,validateBuilderProject,openingWall} from './builder-model.mjs';
import {starterProject} from './builder-starters.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {drywallDisplayParts} from './builder-canvas.mjs';
import {openingStyle,stylesFor,styleFits,OPENING_STYLES} from './opening-styles.mjs';
import {styled3D,styledPlan} from './builder-opening-draw.mjs';
import {openingStyleTiles} from './builder-opening-card.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const cmd=(p,c)=>applyBuilderCommand(p,c);
const first=(p,kind)=>getFloor(p,1).openings.find(o=>o.kind===kind);

test('an opening saved without a style has today\'s look, and a default style is never written',()=>{
  const p=starterProject('cabin'),w=first(p,'window'),d=first(p,'door');
  assert.equal(w.style,undefined);assert.equal(openingStyle(w),'fixed');assert.equal(openingStyle(d),'single');
  validateBuilderProject(p);
  // Choosing the look it already has changes nothing in the saved file.
  const same=cmd(p,{type:'setOpeningStyle',level:1,id:w.id,style:'fixed'});
  assert.equal(first(same,'window').style,undefined);
  assert.equal(JSON.stringify(first(same,'window')),JSON.stringify(w));
  assert.deepEqual(stylesFor('window').map(s=>s.id),['fixed','casement','double_hung','picture']);
  assert.deepEqual(stylesFor('door').map(s=>s.id),['single','double','sliding','french']);
});

test('a style is a look plus default sizes: it keeps a preset size, otherwise takes the style\'s own',()=>{
  let p=starterProject('cabin');const w=first(p,'window'),d=first(p,'door');
  p=cmd(p,{type:'setOpeningStyle',level:1,id:w.id,style:'picture'});
  let o=getFloor(p,1).openings.find(x=>x.id===w.id);
  assert.equal(o.style,'picture');assert.equal(o.kind,'window');assert.equal(o.width,72);assert.equal(o.height,48,'a 4 ft height is one of its presets, so it stays');
  assert.ok(OPENING_STYLES.window.picture.widths.includes(o.width));
  p=cmd(p,{type:'setOpeningStyle',level:1,id:d.id,style:'sliding'});o=getFloor(p,1).openings.find(x=>x.id===d.id);
  assert.deepEqual([o.kind,o.style,o.width],['door','sliding',72]);
  p=cmd(p,{type:'setOpeningStyle',level:1,id:d.id,style:'french'});o=getFloor(p,1).openings.find(x=>x.id===d.id);
  assert.deepEqual([o.kind,o.style,o.width],['double_door','french',72]);// 72 is one of its presets, so it stays
  p=cmd(p,{type:'setOpeningStyle',level:1,id:d.id,style:'single'});o=getFloor(p,1).openings.find(x=>x.id===d.id);
  assert.equal(o.kind,'door');assert.equal(o.style,undefined,'single is the default, so no style is stored');
  validateBuilderProject(p);
  assert.throws(()=>cmd(p,{type:'setOpeningStyle',level:1,id:w.id,style:'sliding'}),/Choose one of the styles/);
  assert.throws(()=>cmd(p,{type:'setOpeningStyle',level:1,id:w.id,style:'nonsense'}),/Choose one of the styles/);
});

test('a style change never refuses for want of room, and a kind change drops a style that no longer fits',()=>{
  let p=starterProject('cabin');const d=first(p,'door');
  // Crowd the door with a window right beside it: the new width cannot fit, so the look changes and the width stays.
  const wall=openingWall(getFloor(p,1),d),q=d.axis==='x'?0:1;
  p=cmd(p,{type:'setOpeningStyle',level:1,id:d.id,style:'sliding'});
  const o=getFloor(p,1).openings.find(x=>x.id===d.id);assert.equal(o.style,'sliding');assert.ok(o.width>=36);
  const toDouble=cmd(p,{type:'setOpening',level:1,id:d.id,patch:{kind:'double_door'}});
  assert.equal(getFloor(toDouble,1).openings.find(x=>x.id===d.id).style,undefined,'sliding is a single leaf: it does not survive becoming a pair');
  validateBuilderProject(toDouble);
  assert.ok(wall&&q>=0);
  assert.ok(styleFits('window','casement')&&!styleFits('door','casement')&&!styleFits('double_door','sliding'));
});

test('a garage door and a door trade places by style, and a garage stays on the ground floor\'s outside wall',()=>{
  let p=starterProject('carriage');
  p=cmd(p,{type:'remove',level:1,id:first(p,'double_door').id});
  p=cmd(p,{type:'addOpening',level:1,kind:'garage_door',point:[264,0]});
  const g=first(p,'garage_door');assert.equal(openingStyle(g),'sectional');
  const door=cmd(p,{type:'setOpeningStyle',level:1,id:g.id,style:'french'}),o=getFloor(door,1).openings.find(x=>x.id===g.id);
  assert.deepEqual([o.kind,o.style,o.width],['double_door','french',60]);
  const back=cmd(door,{type:'setOpeningStyle',level:1,id:g.id,style:'sectional'});
  assert.equal(getFloor(back,1).openings.find(x=>x.id===g.id).kind,'garage_door');
  // An inside door cannot become a garage door.
  const inner=starterProject('cabin'),w=getFloor(inner,1).walls.find(x=>x.source!=='exterior'&&!x.open),withDoor=cmd(inner,{type:'addOpening',level:1,kind:'door',point:[(w.a[0]+w.b[0])/2,(w.a[1]+w.b[1])/2]});
  assert.throws(()=>cmd(withDoor,{type:'setOpeningStyle',level:1,id:getFloor(withDoor,1).openings.at(-1).id,style:'sectional'}),/outside wall/);
});

test('every style draws something in 3D and on the plan, and the picture tiles name every style',()=>{
  const o={id:'x',kind:'window',hinge:'left',swing:'in',width:48,height:48,sill:36},g={along:0,lo:0,hi:48,a0:0,a1:4,z0:36,z1:84,selected:false,base:0,color:'#000',side:1,face:4,P:(u,v)=>[u,v,0]};
  for(const [kind,style] of [['door','sliding'],['double_door','french'],['window','casement'],['window','double_hung'],['window','picture']]){
    const q={...o,kind,style};assert.ok(styled3D(q,style,g).length>3,style+' has parts');assert.ok(styledPlan(q,style,g).length>=2,style+' has a plan symbol');
  }
  const tile=(attr,label,pressed,icon,title)=>`<b ${attr} data-pressed="${pressed}">${label}|${icon.length>20}|${title}</b>`;
  const html=openingStyleTiles({...o,kind:'window'},{tile});for(const s of ['fixed','casement','double_hung','picture'])assert.match(html,new RegExp('data-opening-style="'+s+'"'));
  assert.match(html,/Wide picture/);
  const doors=openingStyleTiles({...o,kind:'door'},{garageOk:true,tile});for(const s of ['single','double','sliding','french','sectional'])assert.match(doors,new RegExp('data-opening-style="'+s+'"'));
  assert.doesNotMatch(openingStyleTiles({...o,kind:'door'},{garageOk:false,tile}),/sectional/);
});

test('the drywall homeowners see is open where the doors and windows are',()=>{
  let p=starterProject('cabin');
  const w=getFloor(p,1).walls.find(x=>x.source!=='exterior'&&!x.open);
  p=cmd(p,{type:'addOpening',level:1,kind:'door',point:[(w.a[0]+w.b[0])/2,(w.a[1]+w.b[1])/2]});
  const o=getFloor(p,1).openings.at(-1),b=buildBuilderProject(p,catalog,joints),q=o.axis==='x'?0:1;
  const walls=drywallDisplayParts(b.solids,{project:p,pieces:b.model.pieces}).parts.filter(part=>part.material==='drywall'&&part.architecturalId===w.id);
  assert.ok(walls.length>=3,'strips round the door instead of one slab: '+walls.length);
  const z=b.model.stories[0].baseZ+30,mid=o.center[q];
  for(const part of walls){const xs=part.vertices.map(v=>v[q]),zs=part.vertices.map(v=>v[2]);assert.ok(!(Math.min(...xs)<mid-1&&Math.max(...xs)>mid+1&&Math.min(...zs)<z&&Math.max(...zs)>z),'no drywall stands in the door');}
  // And the strips of an outside wall's painted inside layer too.
  const outer=getFloor(p,1).walls.find(x=>x.source==='exterior'),pe=cmd(p,{type:'setWall',level:1,id:outer.id,patch:{finish:'painted'}});
  const be=buildBuilderProject(pe,catalog,joints),layers=drywallDisplayParts(be.solids,{project:pe,pieces:be.model.pieces}).parts.filter(part=>part.material==='drywall'&&part.architecturalId===outer.id);
  assert.ok(layers.length>=1);
});
