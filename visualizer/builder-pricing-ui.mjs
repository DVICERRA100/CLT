// Where the approximate cost shows: one quiet line on the summary card with a "How we estimated this" note, a line-by-line
// table in the design package and a fuller breakdown in builder view. String builders only; the app places them.
import {priceRange,priceDelta,priceSources,retrievedText,sourceKindText} from './builder-pricing.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const usd=v=>'$'+Math.round(v).toLocaleString('en-US');
const lower=s=>/^(Sterling|CLT)\b/.test(s)?s:s.charAt(0).toLowerCase()+s.slice(1);
const joinWords=list=>list.length<3?list.join(' and '):list.slice(0,-1).join(', ')+' and '+list.at(-1);
const UNIT_TEXT={ft3:v=>Math.round(v).toLocaleString('en-US')+' ft³',bf:v=>Math.round(v).toLocaleString('en-US')+' board feet',lf:v=>Math.round(v).toLocaleString('en-US')+' ft',ft2:v=>Math.round(v).toLocaleString('en-US')+' ft²',each:v=>String(Math.round(v))};
export const quantityText=l=>l.unit==='each'?(l.detail??String(Math.round(l.qty))):(UNIT_TEXT[l.unit]?.(l.qty)??String(l.qty))+(l.detail?' ('+l.detail+')':'');
const unitPriceText=l=>{const per={ft3:'ft³',bf:'board foot',lf:'ft',ft2:'ft²',each:'each'}[l.unit]??l.unit,money=v=>v>=100?usd(v):'$'+v.toFixed(2);return money(l.unitLow)+' to '+money(l.unitHigh)+(l.unit==='each'?'':' per '+per);};
const CONFIDENCE={low:'low confidence',medium:'medium confidence',high:'high confidence'};
// Categories whose parts are listed under them (framed walls by component, finishes by part), and who to ask when a part has no price.
const SPLIT=new Set(['framed','finishes']),askWho=c=>c.id==='finishes'?'ask a supplier':'ask Sterling';
// Links to a line's sources, numbering repeats from one publisher ("Menards 1, Menards 2").
function sourceLinks(sources){
  const total={};for(const s of sources)total[s.publisher]=(total[s.publisher]??0)+1;const seen={};
  return sources.map(s=>{const n=seen[s.publisher]=(seen[s.publisher]??0)+1;return '<a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer" title="'+esc(s.title+' · '+sourceKindText(s.type)+' · read '+retrievedText(s.retrieved))+'">'+esc(s.publisher)+(total[s.publisher]>1?' '+n:'')+'</a>';}).join(', ');
}
/** What is left out, in words: gaps from the table that apply to this house, plus anything counted that has no sourced price. */
export function notCountedWords(est){
  const known=new Set(est.notIncluded.map(n=>n.id));
  return [...est.notIncluded.map(n=>lower(n.label)),...est.unpriced.filter(u=>!known.has(u.item)).map(u=>lower(u.label))];
}

/** The categories to show: every one with a cost or a quantity in this house; "other" only when something in it is priced. */
export const shownCategories=est=>(est?.categories??[]).filter(c=>c.id!=='other'||c.lines.length);
/** What the owner reads for a category: a range, or plainly "not priced" when nothing in it has a sourced price. */
export function categoryRange(c){return c.status==='unpriced'?null:priceRange(c);}
/** The change in a category's middle estimate: to the nearest $10, or to the nearest $100 once it is $1,000 or more. */
export function categoryDelta(now,next){
  const d=(next?.typical??0)-(now?.typical??0),step=Math.abs(d)>=1000?100:10,r=Math.round(d/step)*step;
  return r?{amount:r,text:(r>0?'+':'−')+usd(Math.abs(r))}:null;
}
/** A category's quantity in words ("210 ft² of wall", "5 cutouts, 67 ft² removed"). */
export const categoryQuantityText=c=>c.fact?.text??[...c.lines,...c.unpriced].map(quantityText).join('; ');
const categorySources=(c,table)=>c.sourceIds.map(id=>table.sources.get(id)).filter(Boolean).map(s=>({id:s.id,publisher:s.publisher,title:s.title,url:s.url,type:s.source_type,retrieved:s.retrieved}));

/**
 * The always-visible breakdown under the summary card's price line: one row per category, "label  $low to $high", an unpriced
 * category plainly "not priced". While a slider or tile previews, each row carries its own change like the total does.
 */
export function priceBreakdownHTML(est,now=est){
  if(!est?.complete||!est.lines.length)return '';
  const before=new Map((now?.categories??[]).map(c=>[c.id,c]));
  return '<ul class="price-breakdown" aria-label="Estimate by part">'+shownCategories(est).map(c=>{
    const r=categoryRange(c),d=est===now?null:categoryDelta(before.get(c.id),c);
    const delta=d?'<span class="stat-delta '+(d.amount>0?'more':'less')+'">'+esc(d.text)+'</span>':'';
    return '<li class="pb-row" data-category="'+esc(c.id)+'"><span class="pb-label">'+esc(c.label)+'</span>'+
     (r?'<span class="pb-amount">'+esc(r.text)+'</span>':'<span class="pb-amount pb-unpriced">not priced</span>')+delta+
     (!r?'<small class="pb-sub">'+esc(categoryQuantityText(c))+' · '+askWho(c)+'</small>':c.status==='partial'?'<small class="pb-sub">'+esc(c.unpriced.map(u=>lower(u.label)).join(', '))+' not priced</small>':'')+'</li>';
  }).join('')+'</ul>';
}

/** The summary card's line: "about $X to $Y", approximate, with the change while a slider or tile previews. */
export function priceLineHTML(est,now=est){
  if(!est?.complete||!est.lines.length)return '';
  const r=priceRange(est),d=est===now?null:priceDelta(now,est);
  return '<p class="price-line"><span class="price-about">about</span> <strong>'+esc(r.text)+'</strong>'+(d?'<span class="stat-delta '+(d.amount>0?'more':'less')+'">'+esc(d.text)+'</span>':'')+' <span class="price-tag">approximate, materials only</span></p>';
}
/** The estimate on the summary card's one-line (plan) form: "about $X to $Y", with the change while a slider or tile previews. */
export function priceCompactHTML(est,now=est){
  if(!est?.complete||!est.lines.length)return '';
  const d=est===now?null:priceDelta(now,est);
  return ' · <span class="summary-price">about '+esc(priceRange(est).text)+(d?'<span class="stat-delta '+(d.amount>0?'more':'less')+'">'+esc(d.text)+'</span>':'')+'</span>';
}
/** The note under it: what is counted and not, the date, and the sources. */
export function priceNoteHTML(est,table){
  if(!est?.complete||!est.lines.length)return '';
  const not=notCountedWords(est);
  return '<details class="price-note"><summary>How we estimated this</summary><div class="price-note-body">'+
   '<p>Approximate, from public online prices read on '+esc(retrievedText(est.retrieved))+' (store listings, cost guides and an industry report). Not a quote.</p>'+
   '<p><strong>Counted:</strong> '+esc(joinWords(est.lines.map(l=>lower(l.label))))+'.</p>'+
   (not.length?'<p><strong>Not counted:</strong> '+esc(not.join('; '))+'.</p>':'')+
   '<p>The panel price is an industry estimate for this kind of panel. Sterling has not published its own, so a real quote may be different.</p>'+
   '<details class="price-sources"><summary>Where the prices come from</summary><ul>'+priceSources(est,table).map(g=>'<li><strong>'+esc(g.label)+'</strong> '+sourceLinks(g.sources)+'</li>').join('')+'</ul></details></div></details>';
}

/**
 * The design package's table and builder view's breakdown. Package: a line-by-line table with numbered sources and the
 * full source list. Builder view: rows with unit prices, confidence and what is left out.
 */
export function priceSectionHTML(est,table,{builder=false}={}){
  if(!est)return '';
  const date=retrievedText(est.retrieved),head='<p class="'+(builder?'metrics-note':'note')+'"><strong>'+esc('Approximate, from public online prices retrieved '+date+'; not a quote')+'.</strong> Materials only, as counted in this design. Each price is a low and a high from public listings or a cost guide; the middle figure is the median.</p>';
  // Beside the approximate-not-a-quote line, the plain words a reader needs before any number: what it leaves out.
  const plain='<p class="price-disclaimer">Not included: tax, delivery, labour and engineering.</p>';
  if(!est.lines.length)return builder?'<section class="builder-section"><h3>Cost estimate</h3>'+head+'<p class="metrics-note">Nothing in this design has a sourced price yet.</p></section>':'<section><h2>Approximate materials cost</h2>'+head+plain+'</section>';
  const groups=priceSources(est,table),numbers=new Map();let n=0;
  for(const g of groups)for(const s of g.sources)if(!numbers.has(s.id))numbers.set(s.id,++n);
  const total=priceRange(est),note=est.complete?'':'<p class="field-help">Some panels do not fit the available sizes yet, so the panel cost is not complete.</p>';
  const notCounted=est.notIncluded.map(x=>'<li><strong>'+esc(x.label)+'</strong> — '+esc(x.reason)+'</li>').join('')+est.unpriced.filter(u=>!est.notIncluded.some(x=>x.id===u.item)).map(u=>'<li><strong>'+esc(u.label)+'</strong> ('+esc(quantityText(u))+') — '+esc(u.reason)+'</li>').join('');
  if(builder){
    return '<section class="builder-section price-builder"><h3>Cost estimate <small>approximate</small></h3>'+head+
     '<div class="price-total"><strong>'+esc(total.text)+'</strong><span>middle '+esc(usd(est.typical))+'</span></div>'+note+
     '<h4>By part</h4>'+shownCategories(est).map(c=>{const r=categoryRange(c),src=categorySources(c,table);
      return '<div class="price-row price-cat"><div><strong>'+esc(c.label)+'</strong><small>'+esc(categoryQuantityText(c))+(c.confidence?' · '+esc(CONFIDENCE[c.confidence]):'')+'</small>'+(src.length?'<small>'+sourceLinks(src)+'</small>':'<small>not priced: '+askWho(c)+'</small>')+
       (SPLIT.has(c.id)?c.lines.map(l=>'<small class="price-sub">'+esc(l.label)+' · '+esc(quantityText(l))+' · '+esc(usd(l.low))+' to '+esc(usd(l.high))+'</small>').join('')+c.unpriced.map(u=>'<small class="price-sub">'+esc(u.label)+' · '+esc(quantityText(u))+' · not priced</small>').join(''):'')+'</div><span class="num">'+(r?esc(r.text):'not priced')+'</span></div>';}).join('')+
     '<h4>Line by line</h4>'+
     est.lines.map(l=>'<div class="price-row"><div><strong>'+esc(l.label)+'</strong><small>'+esc(quantityText(l))+' · '+esc(unitPriceText(l))+' · '+esc(CONFIDENCE[l.confidence]??l.confidence)+'</small><small>'+sourceLinks(groups.find(g=>g.item===l.item).sources)+'</small></div><span class="num">'+esc(usd(l.low))+' to '+esc(usd(l.high))+'</span></div>').join('')+
     (notCounted?'<h4>Not counted</h4><ul class="checklist">'+notCounted+'</ul>':'')+'</section>';
  }
  const cell=v=>'<td class="num">'+v+'</td>',byPart=shownCategories(est).map(c=>{const priced=c.status!=='unpriced',refs=c.sourceIds.map(id=>numbers.get(id)).join(', ');
    return '<tr class="cat-row"><td><strong>'+esc(c.label)+'</strong></td><td>'+esc(categoryQuantityText(c))+'</td>'+(priced?cell(esc(usd(c.low)))+cell(esc(usd(c.typical)))+cell(esc(usd(c.high))):'<td class="num" colspan="3">not priced: '+askWho(c)+'</td>')+'<td class="refs">'+refs+'</td></tr>'+
     (SPLIT.has(c.id)?c.lines.map(l=>'<tr class="cat-sub"><td>'+esc(l.label)+'</td><td>'+esc(quantityText(l))+'</td>'+cell(esc(usd(l.low)))+cell(esc(usd(l.typical)))+cell(esc(usd(l.high)))+'<td class="refs">'+l.sourceIds.map(id=>numbers.get(id)).join(', ')+'</td></tr>').join('')+
      c.unpriced.map(u=>'<tr class="cat-sub cat-unpriced"><td>'+esc(u.label)+'</td><td>'+esc(quantityText(u))+'</td><td class="num" colspan="3">not priced</td><td class="refs"></td></tr>').join(''):'');}).join('');
  return '<section class="price-package"><h2>Approximate materials cost</h2>'+head+plain+note+
   '<h3>By part</h3><table class="price-by-part"><thead><tr><th>Part</th><th>Quantity</th><th class="num">Low</th><th class="num">Middle</th><th class="num">High</th><th>Sources</th></tr></thead><tbody>'+byPart+'</tbody><tfoot><tr><td colspan="2">Total, materials counted here</td>'+cell(esc(usd(est.low)))+cell(esc(usd(est.typical)))+cell(esc(usd(est.high)))+'<td></td></tr></tfoot></table>'+
   '<h3>Line by line</h3><table><thead><tr><th>Item</th><th>Quantity</th><th class="num">Low</th><th class="num">Middle</th><th class="num">High</th><th>Sources</th></tr></thead><tbody>'+
   est.lines.map(l=>'<tr><td>'+esc(l.label)+'</td><td>'+esc(quantityText(l))+'</td><td class="num">'+esc(usd(l.low))+'</td><td class="num">'+esc(usd(l.typical))+'</td><td class="num">'+esc(usd(l.high))+'</td><td class="refs">'+l.sourceIds.map(id=>numbers.get(id)).join(', ')+'</td></tr>').join('')+
   '</tbody><tfoot><tr><td colspan="2">Total, materials counted here</td><td class="num">'+esc(usd(est.low))+'</td><td class="num">'+esc(usd(est.typical))+'</td><td class="num">'+esc(usd(est.high))+'</td><td></td></tr></tfoot></table>'+
   '<p class="field-help">About '+esc(total.text)+'. The low and high ends add every item at its lowest and its highest listed price, so a real total is most likely in between. The panel price is an industry estimate for this kind of panel; Sterling has not published its own price, so a real quote may be different.</p>'+
   (notCounted?'<h3>Not counted in this estimate</h3><ul class="checklist">'+notCounted+'</ul>':'')+
   '<h3>Sources</h3><ol class="price-sources-list">'+[...numbers].map(([id])=>{const s=table.sources.get(id);return '<li id="price-source-'+numbers.get(id)+'">'+esc(s.publisher)+', '+esc(s.title)+' ('+esc(sourceKindText(s.source_type))+', read '+esc(retrievedText(s.retrieved))+'). <a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.url)+'</a></li>';}).join('')+'</ol></section>';
}
