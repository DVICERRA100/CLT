// Approximate cost from public online prices (data/pricing-approx.json). Every number comes from a recorded source
// with a URL and a retrieval date; an item with no sourced price is left out of every total and listed as unpriced.
// This is not a quote, not an availability statement and not a structural result. Pure and deterministic.
import {wallFinish,openingWall} from './builder-model.mjs';
import {finishQuantities} from './builder-look-parts.mjs';
import {lookOf,lookKey} from './builder-look.mjs';

export const PRICE_NOTICE='Approximate, from public online prices; not a quote';
const EPS=1e-6,cents=v=>Math.round(v*100)/100;
const FRAMING_SECTION_IN2=1.5*3.5; // the app's generic 2 x 4

/** Index a price table (the parsed data/pricing-approx.json). Throws on a table that cannot be trusted. */
export function priceTable(raw){
  if(!raw||raw.currency!=='USD'||!Array.isArray(raw.records)||!Array.isArray(raw.sources))throw Error('Price table is not usable');
  const sources=new Map(raw.sources.map(s=>[s.id,s])),records=new Map();
  for(const r of raw.records){
    if(!(r.low>0&&r.low<=r.typical&&r.typical<=r.high))throw Error('Price '+r.id+' is not a low, typical, high range');
    if(!r.source_ids?.length||r.source_ids.some(id=>!sources.has(id)))throw Error('Price '+r.id+' has no recorded source');
    records.set(r.id,r);
  }
  return {raw,sources,records,retrieved:raw.retrieved,notPriced:raw.not_priced??[],label:raw.label??PRICE_NOTICE};
}

// ---- The categories the owner thinks in. Each priced line belongs to exactly one, so the categories add up to the total. ----
export const PRICE_CATEGORIES=[
  {id:'panels',label:'CLT panels',items:['clt_panel','plywood_spline']},
  {id:'beams',label:'Beams',items:['glulam_beam']},
  {id:'posts',label:'Posts',items:['timber_post']},
  {id:'framed',label:'Framed walls',items:['framing_2x4','drywall_half']},
  {id:'openings',label:'Doors and windows',items:['door_interior','door_double_interior','door_exterior','door_double_exterior','window','garage_door_single','garage_door_double']},
  {id:'cutouts',label:'Cutouts',items:['cutout_wall','cutout_stairwell']},
  {id:'finishes',label:'Finishes',items:['siding_wood_lap','siding_fiber_cement_lap','siding_fiber_cement_panel','batten_fiber_cement','siding_stucco','roofing_metal','roofing_shingles','roofing_shakes','trim_1x4','fascia_1x8','railing_cable','railing_wood','lumber_pt_2x4','column_round','column_tapered']}
];
const CATEGORY_OF=new Map(PRICE_CATEGORIES.flatMap(c=>c.items.map(i=>[i,c.id]))),CONFIDENCE_RANK={low:0,medium:1,high:2};
/** Group estimated lines (and the unpriced ones) into categories, each with its own low, typical and high and its own sources. */
function categorize(lines,unpriced,facts){
  const by=new Map(),slot=item=>{const id=CATEGORY_OF.get(item)??'other';if(!by.has(id))by.set(id,{id,label:PRICE_CATEGORIES.find(c=>c.id===id)?.label??'Other',low:0,typical:0,high:0,lines:[],unpriced:[]});return by.get(id);};
  for(const l of lines){const c=slot(l.item);c.lines.push(l);c.low+=l.low;c.typical+=l.typical;c.high+=l.high;}
  for(const u of unpriced)if(u.qty>0&&Number.isFinite(u.qty))slot(u.item).unpriced.push(u);
  return [...PRICE_CATEGORIES.map(c=>c.id),'other'].filter(id=>by.has(id)).map(id=>{
    const c=by.get(id),ids=[...new Set(c.lines.flatMap(l=>l.sourceIds))],rank=c.lines.length?Math.min(...c.lines.map(l=>CONFIDENCE_RANK[l.confidence]??0)):null;
    return {...c,low:cents(c.low),typical:cents(c.typical),high:cents(c.high),status:!c.lines.length?'unpriced':c.unpriced.length?'partial':'priced',
      confidence:rank===null?null:Object.keys(CONFIDENCE_RANK)[rank],sourceIds:ids,...(facts?.[id]?{fact:facts[id]}:{})};
  });
}

/**
 * takeoff: {complete?: boolean, lines: [{item, label, qty, unit, detail?}]}. Prices are per `unit` and a line whose unit
 * differs from its price's is never converted: it is listed as unpriced.
 */
export function estimateCost(takeoff,table){
  const lines=[],unpriced=[];let low=0,typical=0,high=0;
  for(const t of takeoff?.lines??[]){
    const base={item:t.item,label:t.label??t.item,qty:t.qty,unit:t.unit,...(t.detail?{detail:t.detail}:{})};
    if(!(t.qty>0)||!Number.isFinite(t.qty)){if(t.qty!==0)unpriced.push({...base,reason:'The quantity is not a number.'});continue;}
    const p=table.records.get(t.item);
    if(!p){unpriced.push({...base,reason:'No sourced price.'});continue;}
    if(p.unit!==t.unit){unpriced.push({...base,reason:'The price is per '+p.unit+' but the quantity is in '+t.unit+'.'});continue;}
    const line={...base,low:cents(t.qty*p.low),typical:cents(t.qty*p.typical),high:cents(t.qty*p.high),unitLow:p.low,unitTypical:p.typical,unitHigh:p.high,confidence:p.confidence,sourceId:p.source_ids[0],sourceIds:[...p.source_ids]};
    lines.push(line);low+=line.low;typical+=line.typical;high+=line.high;
  }
  // What a reader should know is left out: the table's gaps, shown only when they apply to this house.
  const present=new Set((takeoff?.lines??[]).map(l=>l.item)),priced=new Set(lines.map(l=>l.item));
  const notIncluded=table.notPriced.filter(n=>(!n.when_items||n.when_items.some(i=>present.has(i)))&&!(n.unless_items??[]).some(i=>priced.has(i)));
  return {currency:'USD',low:cents(low),typical:cents(typical),high:cents(high),lines,unpriced,categories:categorize(lines,unpriced,takeoff?.facts),notIncluded,complete:takeoff?.complete!==false,incompleteReason:takeoff?.incompleteReason??'',retrieved:table.retrieved,notice:PRICE_NOTICE};
}

// ---- Quantities the builder already produces, as takeoff lines ----
const sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0);
function clipBetween(poly,k,lo,hi){
  const clip=(pts,keep,at)=>{const out=[];for(let i=0;i<pts.length;i++){const p=pts[i],q=pts[(i+1)%pts.length],pin=keep(p[k]),qin=keep(q[k]);if(pin)out.push(p);if(pin!==qin){const t=(at-p[k])/(q[k]-p[k]);out.push(p.map((v,j)=>v+(q[j]-v)*t));}}return out;};
  return clip(clip(poly,v=>v>=lo-EPS,lo),v=>v<=hi+EPS,hi);
}
function area3(poly){
  if(poly.length<3)return 0;const v=[0,0,0];
  for(let i=0;i<poly.length;i++){const p=poly[i],q=poly[(i+1)%poly.length];v[0]+=p[1]*q[2]-p[2]*q[1];v[1]+=p[2]*q[0]-p[0]*q[2];v[2]+=p[0]*q[1]-p[1]*q[0];}
  return Math.hypot(...v)/2;
}
/** The inside face of every painted outside wall, in ft²: the area of each wall panel cut to that wall's stretch (what the drywall layer covers). */
export function paintedOutsideDrywallFt2(project,built){
  const walls=new Map(project.architecture.floors.flatMap(f=>f.walls.map(w=>[w.id,w]))),pieces=new Map((built.model?.pieces??[]).map(p=>[p.id,p]));
  let in2=0;
  for(const part of built.solids?.parts??[]){
    if(!['wall','gable'].includes(part.application))continue;
    const owners=(part.architecturalIds?.length?part.architecturalIds:[part.architecturalId]).map(id=>walls.get(id)).filter(Boolean);
    if(!owners.length||owners[0].source!=='exterior')continue;
    const painted=owners.filter(w=>wallFinish(w)==='painted'),piece=painted.length?pieces.get(part.pieceId??part.id):null;
    if(!piece?.polygon)continue;
    for(const w of painted){const k=Math.abs(w.a[1]-w.b[1])<EPS?0:1;in2+=area3(clipBetween(piece.polygon,k,Math.min(w.a[k],w.b[k]),Math.max(w.a[k],w.b[k])));}
  }
  return in2/144;
}
const plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many);
/**
 * The takeoff of a built house: the full stock panels bought, beams and posts by volume, stud framing by length,
 * drywall and plywood by area, and every door, window and garage door. Items the builder counts but has no sourced
 * price for (stairs) are included so they are listed as unpriced rather than forgotten.
 */
export function takeoffFromBuilt(project,built){
  const q=built.quantities,lines=[],stocks=built.model?.stocks??[],complete=Boolean(q.clt.takeoffComplete);
  const add=(item,label,qty,unit,detail)=>{if(qty>EPS)lines.push({item,label,qty,unit,...(detail?{detail}:{})});};
  add('clt_panel','Sterling CLT panels',sum(stocks,s=>s.width*s.length*s.thickness)/1728,'ft3',plural(stocks.length,'panel'));
  add('glulam_beam','Glulam beams',q.timber.beamVolumeIn3/144,'bf',q.timber.beamCount?plural(q.timber.beamCount,'beam'):'');
  add('timber_post','Timber posts',q.timber.postVolumeIn3/144,'bf',q.timber.postCount?plural(q.timber.postCount,'post'):'');
  add('framing_2x4','Stud wall framing',q.framing.volumeIn3/FRAMING_SECTION_IN2/12,'lf',q.framing.studCount?plural(q.framing.studCount,'stud')+', '+plural(q.framing.plateCount,'plate'):'');
  add('drywall_half','1/2 inch drywall',2*q.framing.partitionAreaFt2+paintedOutsideDrywallFt2(project,built),'ft2');
  add('plywood_spline','Plywood for joints',q.totals?.splineAreaFt2??0,'ft2');
  // Openings: a door is inside or outside by the wall it sits in; a garage door is single up to 9 ft wide and double beyond.
  const n={door_interior:0,door_double_interior:0,door_exterior:0,door_double_exterior:0,garage_door_single:0,garage_door_double:0};let windowFt2=0,windows=0;
  for(const f of project.architecture.floors)for(const o of f.openings??[]){
    if(o.kind==='window'){windows++;windowFt2+=o.width*o.height/144;continue;}
    if(o.kind==='garage_door'){n[o.width>120?'garage_door_double':'garage_door_single']++;continue;}
    const outside=openingWall(f,o)?.source==='exterior';
    n[(o.kind==='double_door'?'door_double_':'door_')+(outside?'exterior':'interior')]++;
  }
  const names={door_interior:'Inside doors',door_double_interior:'Inside double doors',door_exterior:'Outside doors',door_double_exterior:'Outside double doors',garage_door_single:'Single garage door',garage_door_double:'Double garage door'};
  for(const [item,count] of Object.entries(n))add(item,names[item],count,'each',plural(count,'door'));
  add('window','Windows',windowFt2,'ft2',plural(windows,'window'));
  if(q.stairs?.length)add('stairs','Stairs',q.stairs.length,'each',plural(q.stairs.length,'flight'));
  // Cutouts: openings machined out of CLT wall panels (header pockets are part of their opening) and stairwells cut from floors.
  const cuts=(built.model?.cutouts??[]).filter(c=>c.role==='opening'),cutCount=new Set(cuts.map(c=>c.openingId)).size,cutFt2=sum(cuts,c=>c.areaIn2)/144,wells=q.stairs??[],wellFt2=sum(wells,s=>s.openingAreaFt2??0);
  add('cutout_wall','Door and window cutouts',cutFt2,'ft2',plural(cutCount,'cutout'));
  add('cutout_stairwell','Stairwell cutouts',wellFt2,'ft2',plural(wells.length,'stairwell'));
  const facts={},panelFt3=sum(stocks,x=>x.width*x.length*x.thickness)/1728,splineFt2=q.totals?.splineAreaFt2??0;
  if(panelFt3>EPS)facts.panels={qty:panelFt3,unit:'ft3',text:plural(stocks.length,'panel')+', '+Math.round(panelFt3).toLocaleString('en-US')+' ft³'+(splineFt2>EPS?', plus '+Math.round(splineFt2)+' ft² of joint plywood':'')};
  if(q.framing.partitionAreaFt2>EPS)facts.framed={qty:q.framing.partitionAreaFt2,unit:'ft2',text:Math.round(q.framing.partitionAreaFt2).toLocaleString('en-US')+' ft² of wall'};
  if(cutFt2>EPS||wellFt2>EPS)facts.cutouts={qty:cutFt2+wellFt2,unit:'ft2',text:[cutFt2>EPS&&plural(cutCount,'cutout')+', '+Math.round(cutFt2)+' ft² removed',wellFt2>EPS&&plural(wells.length,'stairwell')].filter(Boolean).join(' and ')};
  const finish=finishTakeoff(project,built);
  if(finish){lines.push(...finish.lines);if(finish.fact)facts.finishes=finish.fact;}
  return {facts,complete,incompleteReason:complete?'':'Some pieces do not fit the available panel sizes yet, so the panel cost is not complete.',lines};
}

// ---- Finishes: the outside as the owner picked it in the Look step (counted by builder-look-parts.mjs), each part priced
// by the record that matches the pick. The look is display only, so none of this touches built.quantities. ----
const BATTEN_SPACING_IN=8; // the look draws a batten over every 8 in board joint (viewer-look.mjs)
const SIMPLE_RAIL_PIECES=3; // a simple railing as drawn: a cap and two rails between the posts
/** The record each look choice is priced by; a choice not listed (square posts, no railing) adds no line. */
export const FINISH_PRICES=Object.freeze({
  cladding:{wood:[['siding_wood_lap','Wood lap siding']],smooth:[['siding_fiber_cement_lap','Smooth siding']],batten:[['siding_fiber_cement_panel','Board and batten panels'],['batten_fiber_cement','Battens']],stucco:[['siding_stucco','Stucco']]},
  roof:{metal:['roofing_metal','Metal roofing'],shingle:['roofing_shingles','Asphalt shingles'],shake:['roofing_shakes','Wood shakes']},
  railing:{simple:['lumber_pt_2x4','Simple railing'],picket:['railing_wood','Picket railing'],cable:['railing_cable','Cable railing']},
  post:{round:['column_round','Round porch columns'],tapered:['column_tapered','Tapered porch columns']}
});
const CLADDING_WORDS={wood:'wood lap siding',smooth:'smooth siding',batten:'board and batten',stucco:'stucco'},ROOF_WORDS={metal:'metal roof',shingle:'shingle roof',shake:'shake roof'};
/**
 * The finish lines for a house: siding by the wall look, roofing by the roof look, trim boards (two to a corner, plus door
 * and window casings), fascia, each railing run by the style it is built in and a column cover for each round or tapered porch post. Square
 * posts are the timber posts themselves, already priced under Posts. Returns null when the look cannot be measured.
 */
export function finishTakeoff(project,built){
  let q;try{q=finishQuantities(project,built);}catch{return null;}
  const lines=[],add=(item,label,qty,unit,detail)=>{if(qty>EPS&&Number.isFinite(qty))lines.push({item,label,qty,unit,...(detail?{detail}:{})});};
  const wall=q.cladding.areaFt2,clad=FINISH_PRICES.cladding[q.cladding.kind]??[];
  for(const [item,label] of clad)item==='batten_fiber_cement'?add(item,label,wall*12/BATTEN_SPACING_IN,'lf','one every '+BATTEN_SPACING_IN+' in'):add(item,label,wall,'ft2');
  const roof=FINISH_PRICES.roof[q.roof.material];if(roof)add(roof[0],roof[1],q.roof.areaFt2,'ft2');
  add('trim_1x4','Trim boards',2*q.trim.cornersFt+q.trim.casingsFt,'lf','corners and door and window casings');
  add('fascia_1x8','Fascia boards',q.trim.fasciaFt,'lf');
  // Railings by the style each run is built in: the balcony and the porch railing can differ (railing.byStyle).
  const byStyle=q.railing.byStyle??{[q.railing.style]:q.railing.lengthFt},len=Object.entries(byStyle).filter(([st])=>FINISH_PRICES.railing[st]).reduce((n,[,ft])=>n+ft,0);
  for(const [style,[item,label]] of Object.entries(FINISH_PRICES.railing)){const ft=byStyle[style]??0;
    item==='lumber_pt_2x4'?add(item,label,ft*SIMPLE_RAIL_PIECES,'lf',Math.round(ft)+' ft of railing, a cap and two rails'):add(item,label,ft,'lf');}
  const post=FINISH_PRICES.post[q.porchPosts.style];if(post)add(post[0],post[1],q.porchPosts.count,'each',plural(q.porchPosts.count,'column'));
  const n=v=>Math.round(v).toLocaleString('en-US'),words=[wall>EPS&&n(wall)+' ft² of '+(CLADDING_WORDS[q.cladding.kind]??'siding'),q.roof.areaFt2>EPS&&n(q.roof.areaFt2)+' ft² of '+(ROOF_WORDS[q.roof.material]??'roof'),
   q.trim.lengthFt>EPS&&n(q.trim.lengthFt)+' ft of trim',len>EPS&&n(len)+' ft of railing',post&&q.porchPosts.count>0&&plural(q.porchPosts.count,'porch column')].filter(Boolean);
  return {lines,fact:words.length?{qty:wall,unit:'ft2',text:words.join(', ')}:null};
}

const estimates=new WeakMap();
/** The estimate for a built house, kept per built object and look so a repaint does not redo the arithmetic. A look change keeps the built house, so the look is part of the key. */
export function estimateBuilt(project,built,table){
  if(!table||!built?.quantities)return null;
  let look='';try{look=lookKey(lookOf(project));}catch{}
  let hit=estimates.get(built);if(hit&&hit.table===table&&hit.look===look)return hit.estimate;
  const estimate=estimateCost(takeoffFromBuilt(project,built),table);estimates.set(built,{table,look,estimate});return estimate;
}

// ---- Words and numbers for the screen ----
const usd=v=>'$'+Math.round(v).toLocaleString('en-US');
const stepFor=v=>v>=10000?1000:v>=2000?100:10;
/** A range the owner can read: the low rounded down and the high rounded up, so the estimate never looks tighter than it is. */
export function priceRange(est){
  const step=stepFor(est.typical),low=Math.floor(est.low/step)*step,high=Math.ceil(est.high/step)*step;
  return {low,high,text:usd(low)+' to '+usd(high)};
}
/** The change in the middle estimate, to the nearest $100, or '' when it is under $100. */
export function priceDelta(now,next){
  const d=Math.round((next.typical-now.typical)/100)*100;
  return d?{amount:d,text:(d>0?'+':'−')+usd(Math.abs(d))}:null;
}
export const retrievedText=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric',timeZone:'UTC'});
const SOURCE_KIND={listing:'retail listing',cost_guide:'cost guide',industry_report:'industry report'};
export const sourceKindText=type=>SOURCE_KIND[type]??type;
/** Where each line's price comes from, as {label, sources:[{id,publisher,title,url,type}]}, in line order. */
export function priceSources(est,table){
  return est.lines.map(l=>({item:l.item,label:l.label,sources:l.sourceIds.map(id=>table.sources.get(id)).filter(Boolean).map(s=>({id:s.id,publisher:s.publisher,title:s.title,url:s.url,type:s.source_type,retrieved:s.retrieved}))}));
}
