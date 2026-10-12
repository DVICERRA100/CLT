// The estimate by part: CLT panels, beams, posts, framed walls as a whole, doors and windows, cutouts. Pure arithmetic over the same lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {applyBuilderCommand} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {starters} from './builder-starters.mjs';
import {priceTable,estimateCost,estimateBuilt,takeoffFromBuilt,PRICE_CATEGORIES} from './builder-pricing.mjs';
import {priceBreakdownHTML,shownCategories,categoryDelta,categoryQuantityText,priceSectionHTML} from './builder-pricing-ui.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const catalog=read('../data/panels.json').records,joints=read('./joints.json'),raw=read('../data/pricing-approx.json'),table=priceTable(raw);
const build=p=>buildBuilderProject(p,catalog,joints);
const start=id=>starters.find(s=>s.id===id).project();
const cents=v=>Math.round(v*100)/100;
const cat=(e,id)=>e.categories.find(c=>c.id===id);
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');

test('the categories add up to the existing total exactly, on every starter, and no line is counted twice',()=>{
  for(const id of ['cabin','family','ranch']){
    const p=start(id),e=estimateBuilt(p,build(p),table);
    for(const k of ['low','typical','high'])assert.equal(cents(e.categories.reduce((n,c)=>n+c[k],0)),e[k],id+' '+k);
    const lines=e.categories.flatMap(c=>c.lines.map(l=>l.item));
    assert.deepEqual([...lines].sort(),e.lines.map(l=>l.item).sort(),id+': every priced line is in exactly one category');
    for(const c of e.categories)assert.equal(cents(c.lines.reduce((n,l)=>n+l.typical,0)),c.typical,c.id+' adds its own lines');
  }
});

test('framed walls are one category priced as a whole, with their components still listed',()=>{
  const p=start('cabin'),b=build(p),e=estimateBuilt(p,b,table),f=cat(e,'framed');
  assert.equal(f.label,'Framed walls');assert.deepEqual(f.lines.map(l=>l.item),['framing_2x4','drywall_half'],'studs, plates and framing, and drywall');
  assert.equal(f.status,'priced');assert.equal(f.typical,cents(f.lines[0].typical+f.lines[1].typical));
  assert.ok(Math.abs(f.fact.qty-b.quantities.framing.partitionAreaFt2)<1e-9);assert.match(f.fact.text,/^\d+ ft² of wall$/,'priced for the whole wall, with its area');
  assert.ok(e.lines.some(l=>l.item==='framing_2x4')&&e.lines.some(l=>l.item==='drywall_half'),'the line items are unchanged');
  assert.deepEqual(['low','typical','high'].map(k=>f[k]>0),[true,true,true]);
});

test('panels, beams, posts and doors and windows each carry their own range, confidence and sources',()=>{
  const p=start('family'),e=estimateBuilt(p,build(p),table);
  assert.deepEqual(e.categories.map(c=>c.id),['panels','beams','posts','framed','openings','cutouts','finishes','other'].filter(id=>cat(e,id)));
  const clt=cat(e,'panels');assert.deepEqual(clt.lines.map(l=>l.item),['clt_panel','plywood_spline']);assert.equal(clt.confidence,'low','the least certain line sets it');
  assert.ok(clt.sourceIds.includes('mtpi-2025')&&clt.sourceIds.length>1);
  const openings=cat(e,'openings');assert.ok(openings.lines.every(l=>/door|window/.test(l.item)));assert.ok(openings.sourceIds.every(id=>table.sources.has(id)));
  for(const c of e.categories){assert.ok(c.low<=c.typical&&c.typical<=c.high);if(c.status!=='unpriced')assert.ok(c.low>0);}
});

test('cutouts: the real quantity is shown, and with no public price they are listed as not priced and left out of every total',()=>{
  const p=start('family'),b=build(p),e=estimateBuilt(p,b,table),c=cat(e,'cutouts');
  assert.equal(c.status,'unpriced');assert.deepEqual([c.low,c.typical,c.high],[0,0,0]);assert.deepEqual(c.lines,[]);
  assert.deepEqual(c.unpriced.map(u=>u.item),['cutout_wall','cutout_stairwell']);
  const openings=new Set(b.model.cutouts.filter(x=>x.role==='opening').map(x=>x.openingId));
  assert.equal(c.unpriced[0].detail,openings.size+' cutouts','headers are part of their opening, not extra cutouts');
  assert.ok(openings.size>=10);assert.equal(c.unpriced[1].detail,'1 stairwell');assert.ok(Math.abs(c.unpriced[1].qty-b.quantities.stairs[0].openingAreaFt2)<1e-9);
  assert.match(categoryQuantityText(c),/^10 cutouts, \d+ ft² removed and 1 stairwell$/);
  assert.ok(e.notIncluded.some(n=>n.id==='cutout_wall')&&e.notIncluded.some(n=>n.id==='cutout_stairwell'));
  const without=estimateCost({...takeoffFromBuilt(p,b),lines:takeoffFromBuilt(p,b).lines.filter(l=>!l.item.startsWith('cutout_'))},table);
  assert.equal(e.typical,without.typical,'excluded from the total');
  assert.ok(!raw.records.some(r=>/cutout/.test(r.id)),'no cutout price is invented');
});

test('a sourced cutout price is picked up by the same table and counted in its category and the total',()=>{
  const p=start('family'),b=build(p),t=takeoffFromBuilt(p,b),line=t.lines.find(l=>l.item==='cutout_wall');
  const extra=priceTable({...raw,records:[...raw.records,{id:'cutout_wall',label:'Cutouts',unit:'ft2',low:10,typical:12,high:15,confidence:'low',source_ids:['mtpi-2025']}]});
  const e=estimateCost(t,extra),base=estimateCost(t,table),c=cat(e,'cutouts');
  assert.equal(c.status,'partial','stairwells would still be unpriced when present');assert.equal(c.typical,cents(line.qty*12));
  assert.equal(cents(e.typical-base.typical),c.typical);for(const k of ['low','typical','high'])assert.equal(cents(e.categories.reduce((n,x)=>n+x[k],0)),e[k]);
});

test('a cabin has cutouts for its five openings and no stairwell; a window adds a cutout and changes doors and windows',()=>{
  const p=start('cabin'),e=estimateBuilt(p,build(p),table);
  assert.match(cat(e,'cutouts').fact.text,/^5 cutouts, \d+ ft² removed$/);assert.ok(!cat(e,'cutouts').unpriced.some(u=>u.item==='cutout_stairwell'));
  const p2=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'window',point:[200,192]}),e2=estimateBuilt(p2,build(p2),table);
  assert.match(cat(e2,'cutouts').fact.text,/^6 cutouts/);assert.ok(cat(e2,'openings').typical>cat(e,'openings').typical,'the window is priced');
  assert.ok(e2.typical>e.typical);
});

test('deterministic: the same house gives identical categories; an unknown priced line goes to Other, last',()=>{
  const p=start('cabin'),b=build(p),a=estimateCost(takeoffFromBuilt(p,b),table),c=estimateCost(takeoffFromBuilt(p,b),table);
  assert.deepEqual(a.categories,c.categories);
  const extraTable=priceTable({...raw,records:[...raw.records,{id:'mystery',label:'Mystery',unit:'ft2',low:1,typical:2,high:3,confidence:'low',source_ids:['mtpi-2025']}]});
  const t=takeoffFromBuilt(p,b),withRoof=estimateCost({...t,lines:[...t.lines,{item:'mystery',label:'Mystery',qty:100,unit:'ft2'}]},extraTable);
  assert.equal(withRoof.categories.at(-1).id,'other');assert.equal(cents(withRoof.categories.reduce((n,x)=>n+x.typical,0)),withRoof.typical);
  assert.deepEqual(PRICE_CATEGORIES.map(x=>x.id),['panels','beams','posts','framed','openings','cutouts','finishes']);
});

test('the card breakdown: at most seven rows, "label  $low to $high", unpriced shown plainly, no cost hidden, no builder words',()=>{
  const p=start('family'),e=estimateBuilt(p,build(p),table),html=priceBreakdownHTML(e);
  const rows=html.match(/<li /g);assert.ok(rows.length<=7&&rows.length>=4);assert.equal(shownCategories(e).length,rows.length);
  assert.match(text(html),/CLT panels \$[\d,]+ to \$[\d,]+/);assert.match(text(html),/Framed walls \$[\d,]+ to \$[\d,]+/);
  assert.match(text(html),/Cutouts not priced \d+ cutouts, \d+ ft² removed and 1 stairwell · ask Sterling/);
  assert.ok(!/\b(ply|sku|layup|span|psf|null|undefined|NaN)\b|cutout_|clt_panel/i.test(text(html)));
  const small=priceTable({currency:'USD',retrieved:'2026-10-06',sources:[{id:'s',publisher:'P',title:'T',url:'https://example.com',source_type:'listing',retrieved:'2026-10-06'}],records:[{id:'glulam_beam',label:'B',unit:'bf',low:2,typical:3,high:4,confidence:'low',source_ids:['s']}]});
  const one=estimateCost({lines:[{item:'glulam_beam',label:'Glulam beams',qty:100,unit:'bf'}]},small);
  assert.equal(priceBreakdownHTML(one).match(/<li /g).length,1,'a house with no posts, doors or cutouts shows only what it has');
  assert.equal(priceBreakdownHTML({...e,complete:false}),'','an incomplete estimate shows nothing, like the total');
});

test('while a slider previews, each row shows its own change; rows without one stay quiet',()=>{
  const p=start('cabin'),now=estimateBuilt(p,build(p),table),p2=applyBuilderCommand(p,{type:'addOpening',level:1,kind:'window',point:[200,192]}),next=estimateBuilt(p2,build(p2),table);
  const html=priceBreakdownHTML(next,now);
  assert.match(html,/data-category="openings"><span class="pb-label">Doors and windows<\/span><span class="pb-amount">[^<]*<\/span><span class="stat-delta more">\+\$\d+<\/span>/);
  assert.ok(!/data-category="beams"[^>]*><span class="pb-label">Beams<\/span><span class="pb-amount">[^<]*<\/span><span class="stat-delta/.test(html));
  assert.ok(!/stat-delta/.test(priceBreakdownHTML(now,now)),'no change shown at rest');
  assert.equal(categoryDelta({typical:1000},{typical:1004}),null);assert.equal(categoryDelta({typical:1000},{typical:1014}).text,'+$10');
  assert.equal(categoryDelta({typical:40000},{typical:41234}).text,'+$1,200');assert.equal(categoryDelta({typical:500},{typical:380}).text,'−$120');
});

test('package and builder view carry the category subtotals above the line table, components under Framed walls, and the Cutouts row',()=>{
  const p=start('family'),e=estimateBuilt(p,build(p),table),pkg=priceSectionHTML(e,table),bld=priceSectionHTML(e,table,{builder:true});
  assert.ok(pkg.indexOf('By part')<pkg.indexOf('Line by line'),'subtotals first');
  assert.match(pkg,/<tr class="cat-sub"><td>Stud wall framing<\/td>/);assert.match(pkg,/<tr class="cat-sub"><td>1\/2 inch drywall<\/td>/);
  assert.match(text(pkg),/Cutouts \d+ cutouts[^|]*not priced: ask Sterling/);
  const ids=[...pkg.matchAll(/id="price-source-(\d+)"/g)].length;assert.ok(ids>0);
  assert.ok(bld.indexOf('By part')<bld.indexOf('Line by line'));assert.match(bld,/Framed walls<\/strong>[\s\S]*Stud wall framing/);assert.match(text(bld),/Cutouts \d+ cutouts[^$]*not priced: ask Sterling[^$]*not priced/);
  assert.ok(pkg.includes('Total, materials counted here')&&pkg.includes('$'+Math.round(e.typical).toLocaleString('en-US')));
});
