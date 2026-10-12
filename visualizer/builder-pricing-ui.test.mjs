// What the owner reads: the card line and note, the package table and the builder breakdown.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {createBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {starters} from './builder-starters.mjs';
import {priceTable,estimateBuilt,estimateCost} from './builder-pricing.mjs';
import {priceLineHTML,priceNoteHTML,priceSectionHTML,notCountedWords,quantityText} from './builder-pricing-ui.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const catalog=read('../data/panels.json').records,joints=read('./joints.json'),table=priceTable(read('../data/pricing-approx.json'));
const text=html=>html.replace(/<[^>]+>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');
// The words the design screen must never show (qa/live-desktop-regressions/homeowner-journeys.mjs).
const builderWords=/\b(ply|psf|sku|TL[357]00S\d*|layup|span table|stock panel|saw cut|strong direction|keep-open|zone-\d+|wall-\d+|room-\d+|null|undefined|NaN)\b/i;
const cabin=starters.find(s=>s.id==='cabin').project(),family=starters.find(s=>s.id==='family').project();
const est=p=>estimateBuilt(p,buildBuilderProject(p,catalog,joints),table);

test('the card says "about" a rounded range, "approximate" and "materials only", in house words only',()=>{
  const e=est(cabin),line=priceLineHTML(e),note=priceNoteHTML(e,table);
  assert.match(text(line),/^ ?about \$[\d,]+ to \$[\d,]+ approximate, materials only ?$/);
  assert.match(text(line),/\$\d{2},000 to \$\d{2},000/,'thousands, rounded outward');
  assert.doesNotMatch(text(line+note),builderWords);
  assert.match(text(note),/Approximate, from public online prices read on October \d+, 2026/);assert.match(text(note),/Not a quote/);
  assert.match(text(note),/Counted: Sterling CLT panels, .*1\/2 inch drywall.*windows, wood lap siding, metal roofing, trim boards, fascia boards and cable railing\./);assert.match(text(note),/Not counted: .*foundation and site work; delivery.*; crane and installation labor/);
  assert.match(text(note),/Sterling has not published its own/);
  assert.match(note,/How we estimated this/);assert.match(note,/Where the prices come from/);
  assert.doesNotMatch(note,/structural|approved|in stock|available/i);
});

test('a preview shows the change beside the range, like the panel count',()=>{
  const now=est(cabin),bigger=createBuilderProject({...structuredClone(defaults),length:432,width:192}),shown=est(bigger);
  const html=priceLineHTML(shown,now);
  assert.match(html,/stat-delta (more|less)/);assert.match(text(html),/[+−]\$[\d,]+/);
  assert.doesNotMatch(priceLineHTML(now,now),/stat-delta/,'no change shown when nothing previews');
  const smaller=est(createBuilderProject({...structuredClone(defaults),length:216,width:192}));assert.match(priceLineHTML(smaller,shown),/stat-delta less/);
});

test('nothing is shown rather than a wrong number: no estimate, nothing priced, or panels that do not fit',()=>{
  assert.equal(priceLineHTML(null),'');assert.equal(priceNoteHTML(null,table),'');
  const none=estimateCost({lines:[]},table);assert.equal(priceLineHTML(none),'');assert.equal(priceNoteHTML(none,table),'');
  const partial=estimateCost({complete:false,lines:[{item:'clt_panel',label:'Sterling CLT panels',qty:10,unit:'ft3'}]},table);assert.equal(priceLineHTML(partial),'');
});

test('the note lists every source of every counted line as a link to a public page',()=>{
  const e=est(cabin),note=priceNoteHTML(e,table),links=[...note.matchAll(/<a href="(https:[^"]+)"/g)].map(m=>m[1]);
  const expected=new Set(e.lines.flatMap(l=>l.sourceIds.map(id=>table.sources.get(id).url)));
  assert.equal(new Set(links).size,expected.size);for(const u of expected)assert.ok(links.includes(u.replace(/&/g,'&amp;'))||links.includes(u),u);
  assert.ok(/rel="noopener noreferrer"/.test(note));
});

test('what is not counted follows the house: stairs only when it has stairs, and never silently',()=>{
  const flat=notCountedWords(est(cabin)),stairs=notCountedWords(est(family));
  assert.ok(!flat.some(w=>/stairs/.test(w)));assert.ok(stairs.some(w=>/stairs/.test(w)));
  for(const w of ['connectors and fasteners','foundation and site work','crane and installation labor','roof underlayment, flashing and ridge caps','house wrap, flashing, paint and stain'])assert.ok(flat.includes(w),w);
});

test('the package table is line by line, states it is approximate with the date, and numbers its sources',()=>{
  const e=est(family),html=priceSectionHTML(e,table),t=text(html);
  assert.match(t,/Approximate, from public online prices retrieved October \d+, 2026; not a quote/);
  assert.equal([...html.matchAll(/<tr><td>(?!Total)/g)].length,e.lines.length);
  assert.match(t,/Total, materials counted here/);assert.match(t,/Not counted in this estimate/);assert.match(t,/Stairs/);
  const used=new Set(e.lines.flatMap(l=>l.sourceIds)),listed=[...html.matchAll(/<li id="price-source-(\d+)">/g)];assert.equal(listed.length,used.size,'every source used is listed once with its address');
  assert.ok([...html.matchAll(/<li id="price-source-\d+">[^]*?<a href="(https:\/\/[^"]+)"/g)].length===used.size);
  assert.doesNotMatch(t,/\b(null|undefined|NaN)\b/);assert.doesNotMatch(html,/structural approval|in stock|is available/i);
  assert.match(t,/Sterling has not published its own price/);
  assert.match(html,/<h2>Approximate materials cost<\/h2>/,'the heading says materials and approximate');
  assert.match(t,/Not included: tax, delivery, labour and engineering\./,'what it leaves out, before the numbers');
  assert.ok(html.indexOf('price-disclaimer')<html.indexOf('<table>'),'the disclaimer comes before the table');
});

test('builder view gets unit prices, confidence and sources, and the same approximate label',()=>{
  const e=est(cabin),html=priceSectionHTML(e,table,{builder:true}),t=text(html);
  assert.match(t,/Cost estimate approximate/);assert.match(t,/Approximate, from public online prices retrieved/);
  assert.match(t,/low confidence/);assert.match(t,/medium confidence/);assert.match(t,/per ft³/);assert.equal([...html.matchAll(/class="price-row"/g)].length,e.lines.length);
  assert.equal(priceSectionHTML(null,table),'');
  assert.match(priceSectionHTML(estimateCost({lines:[]},table),table,{builder:true}),/Nothing in this design has a sourced price yet/);
});

test('quantities read in plain units',()=>{
  assert.equal(quantityText({unit:'ft3',qty:720.3,detail:'20 panels'}),'720 ft³ (20 panels)');
  assert.equal(quantityText({unit:'each',qty:2,detail:'2 doors'}),'2 doors');assert.equal(quantityText({unit:'each',qty:2}),'2');
  assert.equal(quantityText({unit:'bf',qty:148.8,detail:'6 beams'}),'149 board feet (6 beams)');assert.equal(quantityText({unit:'lf',qty:227.8}),'228 ft');
});
