// The one quiet price line on a selected object's card: the same table, the same rules as the house total.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildBuilderProject} from './builder-build.mjs';
import {starters} from './builder-starters.mjs';
import {applyBuilderCommand} from './builder-model.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {priceTable,estimateBuilt} from './builder-pricing.mjs';
import {objectTakeoff,objectPrice,objectPriceHTML,openingTakeoff} from './builder-pricing-objects.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const catalog=read('../data/panels.json').records,joints=read('./joints.json'),spans=read('../data/span_tables.json'),table=priceTable(read('../data/pricing-approx.json'));
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const family=()=>{const p=starters.find(s=>s.id==='family').project();return autoBuild(p,catalog,joints,spans);};

test('every door, window and garage door is priced by the rule the house total uses, so they add up to Doors and windows',()=>{
  for(const id of ['cabin','family','ranch']){
    const p=starters.find(s=>s.id===id).project(),b=buildBuilderProject(p,catalog,joints),e=estimateBuilt(p,b,table);
    let typical=0,n=0;
    for(const f of p.architecture.floors)for(const o of f.openings??[]){
      const est=objectPrice('opening',o,{project:p,built:b,level:f.level},table);assert.equal(est.lines.length,1);typical+=est.typical;n++;
      assert.match(text(objectPriceHTML(est)),/^about \$[\d,]+ to \$[\d,]+ approximate, materials only$/);
    }
    assert.ok(n>=5);assert.ok(Math.abs(typical-e.categories.find(c=>c.id==='openings').typical)<=0.01*n,id+': per-object prices add up to the category (to the cent each)');
  }
});

test('a door is inside or outside by its wall, a window by its area, a garage door by its width',()=>{
  const p=starters.find(s=>s.id==='cabin').project(),f=p.architecture.floors[0];
  const door=f.openings.find(o=>o.kind==='door'),win=f.openings.find(o=>o.kind==='window');
  assert.equal(openingTakeoff(f,door).item,'door_exterior');assert.equal(openingTakeoff(f,win).item,'window');assert.ok(Math.abs(openingTakeoff(f,win).qty-win.width*win.height/144)<1e-9);
  assert.equal(openingTakeoff(f,{...door,kind:'garage_door',width:96}).item,'garage_door_single');assert.equal(openingTakeoff(f,{...door,kind:'garage_door',width:192}).item,'garage_door_double');
  assert.equal(openingTakeoff(f,{...door,kind:'double_door'}).item,'door_double_exterior');
});

test('a beam and its posts, and a framed wall, are priced from their own parts; a stair says it is not priced',()=>{
  const r=family(),p=r.project,b=r.built,ctx={project:p,built:b,level:1};
  const beams=p.shell.supportLayout.assemblies.filter(a=>a.kind==='beam_columns');assert.ok(beams.length>=1,'the app placed a beam');
  const priced=beams.map(a=>objectPrice('support',a,ctx,table)).filter(Boolean);assert.ok(priced.length>=1);
  for(const est of priced){assert.ok(est.lines.some(l=>l.item==='glulam_beam')&&est.low>0&&est.low<=est.typical&&est.typical<=est.high);}
  const beamBf=beams.flatMap(a=>(objectTakeoff('support',a,ctx)??[]).filter(l=>l.item==='glulam_beam')).reduce((n,l)=>n+l.qty,0);
  assert.ok(beamBf<=b.quantities.timber.beamVolumeIn3/144+1e-6,'no beam is counted past the house total');
  const stair=objectPrice('stair',{id:'s'},ctx,table);assert.equal(stair.lines.length,0);assert.equal(objectPriceHTML(stair),'<p class="object-price">Not priced: ask Sterling</p>');
  assert.equal(objectPrice('wall',{id:'x',construction:'clt',a:[0,0],b:[10,0]},ctx,table),null,'a CLT wall has no line of its own');
  assert.equal(objectPriceHTML(null),'');assert.equal(objectPrice('opening',null,ctx,table),null);assert.equal(objectPrice('opening',{},ctx,null),null);
});

test('a framed wall is priced by its studs, plates and framing and both faces of drywall; a post by its volume',()=>{
  const p=starters.find(s=>s.id==='family').project(),b=buildBuilderProject(p,catalog,joints),ctx={project:p,built:b,level:1};
  const walls=p.architecture.floors.flatMap(f=>f.walls.filter(w=>w.construction==='framed'&&w.source!=='exterior').map(w=>[w,f.level]));assert.ok(walls.length>=1,'the family home has stud walls');
  let drywall=0,studs=0;
  for(const [w,level] of walls){const est=objectPrice('wall',w,{...ctx,level},table);assert.deepEqual(est.lines.map(l=>l.item),['framing_2x4','drywall_half']);assert.ok(est.typical>0);drywall+=est.lines[1].qty;studs+=est.lines[0].qty;}
  assert.ok(Math.abs(drywall-2*b.quantities.framing.partitionAreaFt2)<2,'both faces of the stud walls: '+drywall+' vs '+2*b.quantities.framing.partitionAreaFt2);
  assert.ok(Math.abs(studs-b.quantities.framing.volumeIn3/5.25/12)<1e-6*studs+60,'framing length matches the house total');
  const q=applyBuilderCommand(p,{type:'addColumn',level:1,point:[200,100]}),qb=buildBuilderProject(q,catalog,joints),col=q.architecture.floors[0].columns.at(-1);
  const est=objectPrice('column',col,{project:q,built:qb,level:1},table);assert.equal(est.lines[0].item,'timber_post');assert.ok(est.typical>0&&est.lines[0].qty>0);
  assert.match(text(objectPriceHTML(est)),/^about \$\d+ to \$\d+ approximate, materials only$/);
});
