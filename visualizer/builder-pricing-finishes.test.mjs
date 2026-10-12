// Finishes in the approximate cost: the Look step's siding, roofing, trim, railing and porch columns, each priced by the
// record that matches the owner's pick. Changing a look moves the price; built.quantities never change.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {autoBuild} from './builder-autobuild.mjs';
import {starterProject} from './builder-starters.mjs';
import {lookOf,lookWith} from './builder-look.mjs';
import {finishQuantities} from './builder-look-parts.mjs';
import {priceTable,estimateCost,estimateBuilt,takeoffFromBuilt,finishTakeoff,FINISH_PRICES,PRICE_CATEGORIES} from './builder-pricing.mjs';
import {priceBreakdownHTML,priceSectionHTML,notCountedWords} from './builder-pricing-ui.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const catalog=read('../data/panels.json').records,joints=read('./joints.json'),spans=read('../data/span_tables.json'),raw=read('../data/pricing-approx.json'),table=priceTable(raw);
const solved=id=>{const r=autoBuild(starterProject(id),catalog,joints,spans);return {project:r.project,built:r.built};};
const styled=(project,...specs)=>{let look=lookOf(project);for(const s of specs)look=lookWith(look,s);return {...project,look};};
const cents=v=>Math.round(v*100)/100;
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');
const cabin=solved('cabin'),family=solved('family'),ranch=solved('ranch'),carriage=solved('carriage');
const finishes=e=>e.categories.find(c=>c.id==='finishes');
const line=(e,item)=>e.lines.find(l=>l.item===item);
const price=item=>table.records.get(item);

test('every look choice that adds a part is priced by a sourced record, and each finish record is in the Finishes category',()=>{
  const items=[...Object.values(FINISH_PRICES.cladding).flat().map(x=>x[0]),...[FINISH_PRICES.roof,FINISH_PRICES.railing,FINISH_PRICES.post].flatMap(o=>Object.values(o).map(x=>x[0])),'trim_1x4','fascia_1x8'];
  const cat=PRICE_CATEGORIES.find(c=>c.id==='finishes');
  for(const id of items){assert.ok(cat.items.includes(id),id+' is a finish');if(id!=='siding_stucco')assert.ok(price(id)?.source_ids.length,id+' has a sourced price');}
  assert.equal(price('siding_stucco'),undefined,'stucco has no credible materials-only price, so it has no record');
  assert.ok(raw.not_priced.some(n=>n.id==='siding_stucco'&&n.when_items?.includes('siding_stucco')),'and it says why when a house uses it');
  for(const id of ['roof_covering','railings','cladding'])assert.ok(!raw.not_priced.some(n=>n.id===id),id+' is no longer listed as unpriced');
});

test('the finish lines are the Look step\'s own quantities, mapped by the look, and the arithmetic is quantity times price',()=>{
  // The family's porch is at the ground; give it a cable porch railing so every kind of finish line is present.
  const b=family.built,p=styled(family.project,'porchRail:cable'),q=finishQuantities(p,b),look=lookOf(p);
  assert.equal(look.wall.kind,'batten');assert.equal(look.roof.kind,'shingle');assert.ok(q.railing.byStyle.cable>0);
  const e=estimateBuilt(p,b,table),f=finishes(e);
  assert.equal(line(e,'siding_fiber_cement_panel').qty,q.cladding.areaFt2,'board and batten: panels over the clad wall area');
  assert.ok(Math.abs(line(e,'batten_fiber_cement').qty-q.cladding.areaFt2*12/8)<1e-9,'and a batten every 8 in, as drawn');
  assert.equal(line(e,'roofing_shingles').qty,q.roof.areaFt2);
  assert.ok(Math.abs(line(e,'trim_1x4').qty-(2*q.trim.cornersFt+q.trim.casingsFt))<1e-9,'two boards to a corner, plus casings');
  assert.equal(line(e,'fascia_1x8').qty,q.trim.fasciaFt);
  assert.equal(line(e,'railing_cable').qty,q.railing.byStyle.cable,'railing priced by the style each run is built in');
  for(const l of f.lines){
    const r=price(l.item);assert.equal(l.unit,r.unit);
    assert.deepEqual([l.low,l.typical,l.high],[cents(l.qty*r.low),cents(l.qty*r.typical),cents(l.qty*r.high)],l.item);
    assert.deepEqual(l.sourceIds,r.source_ids);
  }
  for(const k of ['low','typical','high'])assert.equal(f[k],cents(f.lines.reduce((n,l)=>n+l[k],0)),'the category adds its lines: '+k);
  for(const k of ['low','typical','high'])assert.equal(cents(e.categories.reduce((n,c)=>n+c[k],0)),e[k],'the categories still add up to the total: '+k);
  assert.equal(f.status,'priced');assert.match(f.fact.text,/^[\d,]+ ft² of board and batten, [\d,]+ ft² of shingle roof, [\d,]+ ft of trim, [\d,]+ ft of railing, 3 porch columns$/);
  assert.equal(look.post,'tapered');assert.equal(line(e,'column_tapered').qty,q.porchPosts.count);assert.equal(line(e,'column_tapered').detail,'3 columns');
});

test('changing a look moves the price, and only the finishes move',()=>{
  const {project:p,built:b}=cabin,base=estimateBuilt(p,b,table);
  const at=(...specs)=>estimateBuilt(styled(p,...specs),b,table);
  const others=e=>e.categories.filter(c=>c.id!=='finishes').map(c=>[c.id,c.typical]);
  // Siding: wood lap costs more than smooth fiber cement; board and batten adds battens to the panels.
  const wood=at('wall.kind:wood'),smooth=at('wall.kind:smooth'),batten=at('wall.kind:batten');
  assert.ok(wood.typical>smooth.typical,'wood lap siding is dearer than smooth siding');
  assert.ok(line(batten,'batten_fiber_cement')&&line(batten,'siding_fiber_cement_panel')&&!line(batten,'siding_wood_lap'));
  // Roof: shakes are the dearest; metal costs more than shingles at the typical price.
  const metal=at('roof.kind:metal'),shingle=at('roof.kind:shingle'),shake=at('roof.kind:shake');
  assert.ok(shake.typical>metal.typical&&metal.typical>shingle.typical);
  // Porch railing (none by default): cable (a full system with posts) is dearer than picket, picket than a simple rail.
  const none=at('porchRail:none'),simple=at('porchRail:simple'),picket=at('porchRail:picket'),cable=at('porchRail:cable');
  assert.ok(!finishes(none).lines.some(l=>['railing_cable','railing_wood','lumber_pt_2x4'].includes(l.item)));
  assert.ok(cable.typical>picket.typical&&picket.typical>simple.typical&&simple.typical>none.typical);
  assert.ok(Math.abs(line(simple,'lumber_pt_2x4').qty-3*finishQuantities(styled(p,'porchRail:simple'),b).railing.byStyle.simple)<1e-9,'a cap and two rails');
  assert.equal(none.typical,base.typical,'the cabin starts with no porch railing');
  // Posts: a square post is the timber post (priced under Posts); round and tapered add a column cover per post.
  const square=at('post:square'),round=at('post:round'),tapered=at('post:tapered');
  assert.equal(finishQuantities(p,b).porchPosts.count,3);
  assert.ok(!finishes(square).lines.some(l=>/^column_/.test(l.item)));
  assert.equal(line(round,'column_round').qty,3);assert.equal(line(tapered,'column_tapered').qty,3);
  assert.ok(tapered.typical>round.typical&&round.typical>square.typical);
  // Colours never move the price.
  assert.equal(at('wall.color:#5c4033','roof.color:#8a4b3c','trim:#3a3f44').typical,at().typical);
  for(const e of [wood,smooth,batten,shake,none,cable,round])assert.deepEqual(others(e),others(base),'the rest of the estimate is untouched');
});

test('balcony and porch railings are priced by the style each one is built in',()=>{
  const {project:p,built:b}=carriage,q=finishQuantities(p,b),e=estimateBuilt(p,b,table);
  assert.ok(q.railing.byStyle.cable>0,'the carriage house has a balcony railing');assert.equal(line(e,'railing_cable').qty,q.railing.byStyle.cable);
  assert.equal(estimateBuilt(styled(p,'porchRail:picket'),b,table).typical,e.typical,'no porch at the ground, so the porch railing adds nothing');
  const simple=estimateBuilt(styled(p,'rail:simple'),b,table);
  assert.ok(!line(simple,'railing_cable'));assert.ok(Math.abs(line(simple,'lumber_pt_2x4').qty-3*q.railing.byStyle.cable)<1e-9);assert.ok(simple.typical<e.typical);
  // Both kinds at once: a cabin with a picket porch railing has one picket line and no other railing line.
  const c=styled(cabin.project,'porchRail:picket','rail:simple'),qc=finishQuantities(c,cabin.built),ec=estimateBuilt(c,cabin.built,table);
  assert.deepEqual(Object.keys(qc.railing.byStyle),['picket']);assert.equal(line(ec,'railing_wood').qty,qc.railing.byStyle.picket);assert.ok(!line(ec,'lumber_pt_2x4'));
});

test('a look change keeps the built house, and the cached estimate follows the look',()=>{
  const {project:p,built:b}=cabin,before=JSON.stringify(b.quantities);
  const a=estimateBuilt(styled(p,'roof.kind:metal'),b,table),c=estimateBuilt(styled(p,'roof.kind:shake'),b,table),a2=estimateBuilt(styled(p,'roof.kind:metal'),b,table);
  assert.notEqual(a.typical,c.typical,'the same built house with another roof is not served from the cache');
  assert.equal(JSON.stringify(a2),JSON.stringify(a));
  assert.equal(JSON.stringify(b.quantities),before,'built.quantities is unchanged by pricing');
});

test('stucco has no sourced price: it is listed as not priced, says why, and is left out of every total',()=>{
  const {project:p,built:b}=ranch;assert.equal(lookOf(p).wall.kind,'stucco');
  const e=estimateBuilt(p,b,table),f=finishes(e);
  assert.ok(!e.lines.some(l=>l.item==='siding_stucco'));
  assert.deepEqual(f.unpriced.map(u=>u.item),['siding_stucco']);assert.equal(f.status,'partial');
  assert.equal(f.unpriced[0].qty,finishQuantities(p,b).cladding.areaFt2);
  const withWood=estimateBuilt(styled(p,'wall.kind:wood'),b,table);
  assert.equal(cents(withWood.typical-e.typical),line(withWood,'siding_wood_lap').typical,'the stucco wall adds nothing to the total');
  for(const k of ['low','typical','high'])assert.equal(f[k],cents(f.lines.reduce((n,l)=>n+l[k],0)));
  assert.ok(notCountedWords(e).includes('stucco'),'"Not counted" names it once');assert.equal(notCountedWords(e).filter(w=>w==='stucco').length,1);
  assert.match(e.notIncluded.find(n=>n.id==='siding_stucco').reason,/disagree/);
  assert.match(text(priceBreakdownHTML(e)),/Finishes \$[\d,]+ to \$[\d,]+ stucco not priced/);
  assert.ok(!estimateBuilt(styled(p,'wall.kind:wood'),b,table).notIncluded.some(n=>n.id==='siding_stucco'),'a house without stucco is not told about it');
});

test('the summary card and the package show Finishes by part, approximate and sourced like every other line',()=>{
  const b=family.built,p=styled(family.project,'porchRail:cable'),e=estimateBuilt(p,b,table);
  const card=text(priceBreakdownHTML(e));assert.match(card,/Finishes \$[\d,]+ to \$[\d,]+/);
  const pkg=priceSectionHTML(e,table),t=text(pkg);
  assert.match(t,/Finishes [\d,]+ ft² of board and batten.* \$[\d,]+ \$[\d,]+ \$[\d,]+/);
  for(const label of ['Board and batten panels','Battens','Asphalt shingles','Trim boards','Fascia boards','Cable railing'])assert.ok((pkg.match(new RegExp('<tr class="cat-sub"><td>'+label+'</td>','g'))??[]).length===1,label+' is a sub-row under Finishes');
  assert.match(t,/Approximate, from public online prices retrieved October 12, 2026; not a quote/);
  for(const id of e.lines.flatMap(l=>l.sourceIds))assert.ok(pkg.includes(table.sources.get(id).url.replace(/&/g,'&amp;')),id+' is listed with its address');
  const builder=text(priceSectionHTML(e,table,{builder:true}));assert.match(builder,/Battens · [\d,]+ ft \(one every 8 in\) · \$[\d,]+ to \$[\d,]+/);
});

test('deterministic: the same house and look give the same finish lines, and a house that cannot be measured simply has none',()=>{
  const {project:p,built:b}=family;
  assert.equal(JSON.stringify(finishTakeoff(p,b)),JSON.stringify(finishTakeoff(structuredClone(p),b)));
  assert.equal(JSON.stringify(estimateCost(takeoffFromBuilt(p,b),table)),JSON.stringify(estimateCost(takeoffFromBuilt(p,b),table)));
  assert.equal(finishTakeoff(p,{quantities:b.quantities}),null);
  const bare=takeoffFromBuilt(p,{...b,model:undefined,solids:undefined});assert.ok(!bare.lines.some(l=>PRICE_CATEGORIES.find(c=>c.id==='finishes').items.includes(l.item)));
});
