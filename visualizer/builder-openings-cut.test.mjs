import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build} from './model.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {createBuilderProject,applyBuilderCommand,getFloor,openingWall} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {starterProject} from './builder-starters.mjs';
import {cutoutsForPiece} from './openings-cut.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const run=p=>buildBuilderProject(p,catalog,joints);
const cmd=(p,c)=>applyBuilderCommand(p,c);
const without=p=>{const q=structuredClone(p);for(const f of q.architecture.floors)f.openings=[];return q;};
const mid=w=>[(w.a[0]+w.b[0])/2,(w.a[1]+w.b[1])/2];
const sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0);

test('a cut-out is a real void in a closed solid: volume and removed volume agree, and a piece with none is untouched',()=>{
  const piece={id:'W1',application:'wall',pieceId:'W1',polygon:[[0,0,0],[92,0,0],[92,0,108],[0,0,108]],extrusion:[0,4,0],thickness:4,widthAxis:[1,0,0],lengthAxis:[0,0,1],strongAxis:'vertical',clipPlanes:[],
    operations:[{id:'c',kind:'cutout',start:20,end:56,depthStart:0,depthEnd:1,lengthStart:36,lengthEnd:84}],status:'conceptual'};
  const part=buildSolids({pieces:[piece],seams:[],supports:{members:[]}}).parts[0];
  assert.ok(validateSolid(part).valid,validateSolid(part).errors.join('; '));
  assert.ok(Math.abs(part.volumeIn3-(92*108-36*48)*4)<1e-6,'a 36 x 48 window comes out of the wall');
  assert.ok(Math.abs(part.removedVolumeIn3-36*48*4)<1e-6);
  // A door that starts at the bottom edge is a notch, still one closed solid.
  const door=buildSolids({pieces:[{...piece,id:'W2',pieceId:'W2',operations:[{id:'d',kind:'cutout',start:10,end:46,depthStart:0,depthEnd:1,lengthStart:0,lengthEnd:80}]}],seams:[],supports:{members:[]}}).parts[0];
  assert.ok(validateSolid(door).valid&&Math.abs(door.volumeIn3-(92*108-36*80)*4)<1e-6);
  // A pocket in one face only removes part of the thickness.
  const pocket=buildSolids({pieces:[{...piece,id:'W3',pieceId:'W3',operations:[{id:'p',kind:'cutout',start:17,end:59,depthStart:.25,depthEnd:1,lengthStart:84,lengthEnd:93}]}],seams:[],supports:{members:[]}}).parts[0];
  assert.ok(validateSolid(pocket).valid&&Math.abs(pocket.removedVolumeIn3-42*9*3)<1e-6);
  const plain=buildSolids({pieces:[{...piece,id:'W4',pieceId:'W4',operations:[]}],seams:[],supports:{members:[]}}).parts[0];
  assert.equal(plain.removedVolumeIn3,0);
});

test('an opening is cut from the panels it crosses, each piece on its own, and the whole panel is still ordered',()=>{
  let p=starterProject('cabin');
  const base=run(without(p)),cut=run(p);
  assert.equal(cut.model.pieces.length,base.model.pieces.length,'no panel is dropped for a window');
  assert.deepEqual(cut.model.stocks.map(s=>[s.sku,s.assignments.length]),base.model.stocks.map(s=>[s.sku,s.assignments.length]),'the purchase is unchanged');
  assert.equal(cut.model.totals.purchasedFt2,base.model.totals.purchasedFt2);
  const gone=cut.model.totals.cutoutFt2;assert.ok(gone>50);
  assert.ok(Math.abs(base.model.totals.installedFt2-cut.model.totals.installedFt2-gone)<1e-6,'net panel area drops by the cut-out area');
  assert.ok(cut.solids.totals.cltVolumeIn3<base.solids.totals.cltVolumeIn3,'and so does the CLT volume');
  assert.ok(cut.solids.parts.every(x=>validateSolid(x).valid),'every solid stays closed');
  // What the solids lose is what the cut-outs remove, through the whole thickness (a header pocket only part of it).
  const opsVolume=cut.model.pieces.flatMap(x=>x.operations).filter(o=>o.kind==='cutout').reduce((n,o)=>n+(o.end-o.start)*(o.lengthEnd-o.lengthStart)*(o.depthEnd-o.depthStart)*4.125,0),lost=base.solids.totals.cltVolumeIn3-cut.solids.totals.cltVolumeIn3;
  assert.ok(lost<=opsVolume+1e-6&&lost>opsVolume*.95,'the solids lose what the operations remove (less any seam recess they overlap): '+lost+' vs '+opsVolume);
  assert.ok(cut.model.pieces.filter(x=>x.operations.some(o=>o.kind==='cutout')).every(x=>x.application==='wall'));
});

test('an opening across a panel seam is cut in both pieces and the areas add up',()=>{
  let p=starterProject('cabin');
  // The long wall has a seam every 92 in; put a 72 in window right across the first one.
  const f=getFloor(p,1),wall=f.walls.filter(w=>w.source==='exterior'&&w.a[1]===w.b[1]).sort((a,b)=>Math.abs(b.b[0]-b.a[0])-Math.abs(a.b[0]-a.a[0]))[0],x0=Math.min(wall.a[0],wall.b[0]);
  p=cmd(without(p),{type:'addOpening',level:1,kind:'window',point:[x0+92,wall.a[1]]});
  p=cmd(p,{type:'setOpening',level:1,id:getFloor(p,1).openings[0].id,patch:{width:72}});
  const o=getFloor(p,1).openings[0],b=run(p),cuts=b.model.pieces.filter(x=>x.operations.some(op=>op.kind==='cutout'&&op.openingId===o.id));
  assert.ok(cuts.length>=2,'the window is cut from more than one panel');
  assert.ok(Math.abs(b.model.totals.cutoutFt2*144-sum(cuts,x=>x.cutoutAreaIn2))<1e-6);
  assert.ok(Math.abs(sum(cuts,x=>x.cutoutAreaIn2)-(72*48+(72+2*3)*9))<10,'the net area lost is the window plus the pocket over it: '+sum(cuts,x=>x.cutoutAreaIn2));
  assert.ok(b.solids.parts.every(x=>validateSolid(x).valid));
});

test('the same house builds the same cut-outs every time and every starter builds with openings',()=>{
  for(const id of ['cabin','adu','family','ranch','carriage']){
    const p=starterProject(id),a=run(p),b=run(structuredClone(p));
    assert.equal(JSON.stringify(a.model.totals),JSON.stringify(b.model.totals),id);
    assert.equal(JSON.stringify(a.model.cutouts),JSON.stringify(b.model.cutouts),id);
    assert.ok(a.solids.parts.every(x=>validateSolid(x).valid),id+': closed solids');
    assert.ok(a.quantities.openings.count>0&&a.quantities.openings.cutoutFt2>0,id);
    assert.ok(a.quantities.openings.headers.every(h=>h.ok),id+': every header fits');
    assert.equal(a.quantities.openings.headerCount,a.quantities.openings.glulamHeaderCount+a.quantities.openings.framingHeaderCount);
  }
});

test('a garage door is cut out of the CLT, with no shipping base claimed, and a panel wholly inside an opening is not ordered',()=>{
  let p=starterProject('carriage');
  p=cmd(p,{type:'remove',level:1,id:getFloor(p,1).openings.find(o=>o.kind==='double_door').id});
  p=cmd(p,{type:'addOpening',level:1,kind:'garage_door',point:[264,0]});
  const garage=getFloor(p,1).openings.find(o=>o.kind==='garage_door'),b=run(p);
  const ops=b.model.pieces.flatMap(x=>x.operations).filter(o=>o.openingId===garage.id);
  assert.ok(ops.some(o=>o.role==='opening')&&ops.some(o=>o.role==='header'),'cut out, with a header pocket over it');
  assert.ok(ops.every(o=>o.shippingBaseIn===null),'the 2 1/2 in shipping base is only claimed for doors');
  assert.ok(b.solids.parts.every(x=>validateSolid(x).valid));
  const h=b.quantities.openings.headers.find(x=>x.openingId===garage.id);assert.ok(h.ok&&h.spanIn===garage.width);
  // A 16 ft garage door leaves whole panels inside the opening: they are simply not ordered.
  const wide=cmd(p,{type:'setOpening',level:1,id:garage.id,patch:{width:192}}),c=run(wide);
  assert.ok(c.model.pieces.length<=b.model.pieces.length+2);
  assert.ok(c.model.pieces.every(x=>x.area>0));
});

test('doors keep their shipping base noted, windows do not, and offcuts are recorded with their size',()=>{
  const p=starterProject('cabin'),b=run(p);
  const door=b.model.pieces.flatMap(x=>x.operations).filter(o=>o.kind==='cutout'&&o.openingKind==='door'&&o.role==='opening');
  assert.ok(door.length&&door.every(o=>o.shippingBaseIn===2.5));
  assert.ok(b.model.pieces.flatMap(x=>x.operations).filter(o=>o.kind==='cutout'&&o.openingKind==='window').every(o=>o.shippingBaseIn===null));
  const o=b.model.cutouts.find(c=>c.role==='opening');assert.ok(o.widthIn>0&&o.heightIn>0&&o.areaIn2>0);
  assert.equal(typeof o.reusablePotential,'boolean');
  assert.equal(b.model.structuralApproval,false);
});

test('a door in a stud partition opens up the framing: kings, jacks, a header, no stud inside, and the framing is counted',()=>{
  let p=starterProject('cabin');
  const f=getFloor(p,1),w=f.walls.filter(x=>x.source!=='exterior'&&!x.open).sort((a,c)=>Math.hypot(c.b[0]-c.a[0],c.b[1]-c.a[1])-Math.hypot(a.b[0]-a.a[0],a.b[1]-a.a[1]))[0];
  const before=run(p);p=cmd(p,{type:'addOpening',level:1,kind:'door',point:mid(w)});
  const o=getFloor(p,1).openings.at(-1),after=run(p),q=o.axis==='x'?0:1,lo=o.center[q]-o.width/2,hi=o.center[q]+o.width/2;
  assert.equal(openingWall(getFloor(p,1),o).construction,'framed');
  const parts=after.solids.parts.filter(x=>x.supportAssemblyId?.includes(w.id));
  const roles=id=>parts.filter(x=>x.id.includes(id));
  assert.equal(roles('-king-').length,2);assert.equal(roles('-jack-').length,2);assert.equal(roles('-header-').length,1);
  assert.equal(roles('-header-')[0].headerKind,'framing');
  assert.ok(roles('-plate-bottom').length>=2,'the bottom plate is left out across the door');
  // Nothing full height stands in the opening.
  for(const s of parts.filter(x=>x.memberRole==='stud')){const xs=s.vertices.map(v=>v[q]),z=s.vertices.map(v=>v[2]),a=Math.min(...xs),c=Math.max(...xs);
    if(a>=lo-.01&&c<=hi+.01)assert.ok(Math.min(...z)>after.model.stories[0].baseZ+o.sill+o.height-.01,'only a cripple above the header is inside the opening');}
  assert.ok(after.quantities.framing.studCount>before.quantities.framing.studCount-3,'the framing is counted');
  assert.ok(after.quantities.framing.memberCount>before.quantities.framing.memberCount);
  assert.ok(after.solids.parts.every(x=>validateSolid(x).valid));
  // A partition door removes no CLT.
  assert.equal(after.model.pieces.filter(x=>x.operations.some(op=>op.openingId===o.id)).length,0);
});

test('a wood wall that carries load is CLT: its door is cut from the panels and gets a glulam header in a pocket',()=>{
  let p=starterProject('cabin');
  const f=getFloor(p,1),w=f.walls.find(x=>x.source!=='exterior'&&!x.open);
  p=cmd(p,{type:'setWall',level:1,id:w.id,patch:{finish:'wood'}});
  p=cmd(p,{type:'addOpening',level:1,kind:'door',point:mid(w)});
  const o=getFloor(p,1).openings.at(-1),b=run(p);
  assert.equal(openingWall(getFloor(p,1),o).construction,'clt');
  const ops=b.model.pieces.flatMap(x=>x.operations).filter(op=>op.openingId===o.id);
  assert.ok(ops.some(op=>op.role==='opening')&&ops.some(op=>op.role==='header'),'opening and header pocket are both machined');
  const header=b.solids.parts.find(x=>x.headerOpeningId===o.id);
  assert.ok(header&&header.material==='glulam'&&header.headerKind==='glulam');
  assert.ok(b.quantities.openings.glulamHeaderCount>=1&&b.quantities.openings.glulamHeaderVolumeIn3>0);
  assert.ok(!b.quantities.timber.beamCount||b.quantities.timber.beamCount===run(without(p)).quantities.timber.beamCount,'a header is not counted as a beam');
});

test('removing an opening puts the CLT back and takeoff returns to the plain wall',()=>{
  const p=starterProject('cabin'),base=run(without(p)),a=run(p),id=getFloor(p,1).openings[0].id,gone=run(cmd(p,{type:'remove',level:1,id}));
  assert.ok(gone.model.totals.installedFt2>a.model.totals.installedFt2&&gone.model.totals.installedFt2<base.model.totals.installedFt2+1e-6);
  assert.equal(gone.quantities.openings.count,a.quantities.openings.count-1);
});
