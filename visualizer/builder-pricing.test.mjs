// The cost engine: pure arithmetic over the builder's own quantities and the sourced price table.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {createBuilderProject,applyBuilderCommand,getFloor} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {starters} from './builder-starters.mjs';
import {priceTable,estimateCost,estimateBuilt,takeoffFromBuilt,paintedOutsideDrywallFt2,priceRange,priceDelta,priceSources,retrievedText,PRICE_NOTICE} from './builder-pricing.mjs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const catalog=read('../data/panels.json').records,joints=read('./joints.json'),raw=read('../data/pricing-approx.json'),table=priceTable(raw);
const build=p=>buildBuilderProject(p,catalog,joints);
const shell=patch=>({...structuredClone(defaults),...patch});
const house=(patch={})=>createBuilderProject(shell({length:288,width:192,pitch:8,...patch}));
const small=priceTable({currency:'USD',retrieved:'2026-10-06',label:PRICE_NOTICE,not_priced:[{id:'x',label:'X',reason:'r'},{id:'stairs',label:'Stairs',reason:'r',when_items:['stairs']},{id:'roof',label:'Roof',reason:'r',unless_items:['door']}],
 sources:[{id:'s1',publisher:'P',title:'T',url:'https://example.com/a',source_type:'listing',retrieved:'2026-10-06'}],
 records:[{id:'beam',label:'Beam',unit:'bf',low:2,typical:3,high:4,confidence:'medium',source_ids:['s1']},{id:'door',label:'Door',unit:'each',low:100,typical:150,high:200,confidence:'low',source_ids:['s1']}]});

test('estimateCost multiplies each quantity by its low, typical and high price and adds the lines',()=>{
  const e=estimateCost({lines:[{item:'beam',label:'Beams',qty:10,unit:'bf',detail:'2 beams'},{item:'door',label:'Doors',qty:2,unit:'each'}]},small);
  assert.deepEqual([e.low,e.typical,e.high],[220,330,440]);
  assert.deepEqual(e.lines.map(l=>[l.item,l.low,l.typical,l.high,l.sourceId,l.detail]),[['beam',20,30,40,'s1','2 beams'],['door',200,300,400,'s1',undefined]]);
  assert.equal(e.currency,'USD');assert.equal(e.notice,PRICE_NOTICE);assert.equal(e.complete,true);assert.deepEqual(e.unpriced,[]);
});

test('unpriced items are excluded from every total and listed',()=>{
  const e=estimateCost({lines:[{item:'beam',label:'Beams',qty:10,unit:'bf'},{item:'stairs',label:'Stairs',qty:1,unit:'each'},{item:'door',label:'Doors',qty:3,unit:'ft2'},{item:'door',label:'Doors',qty:-1,unit:'each'}]},small);
  assert.deepEqual([e.low,e.typical,e.high],[20,30,40],'only the priced beam is counted');
  assert.deepEqual(e.lines.map(l=>l.item),['beam']);
  assert.deepEqual(e.unpriced.map(u=>[u.item,u.reason]),[['stairs','No sourced price.'],['door','The price is per each but the quantity is in ft2.'],['door','The quantity is not a number.']]);
  assert.equal(estimateCost({lines:[{item:'beam',label:'B',qty:0,unit:'bf'}]},small).lines.length,0,'a zero quantity is simply absent');
  assert.equal(estimateCost({lines:[]},small).typical,0);
  assert.equal(estimateCost({lines:[{item:'beam',qty:1,unit:'bf'}],complete:false,incompleteReason:'why'},small).complete,false);
});

test('the gaps shown are the ones that apply: a gap can wait for an item or yield to a priced one',()=>{
  const ids=e=>e.notIncluded.map(n=>n.id);
  assert.deepEqual(ids(estimateCost({lines:[{item:'beam',qty:1,unit:'bf'}]},small)),['x','roof'],'no stairs, no door: stairs stays out and the roof gap shows');
  assert.deepEqual(ids(estimateCost({lines:[{item:'beam',qty:1,unit:'bf'},{item:'stairs',qty:1,unit:'each'}]},small)),['x','stairs','roof']);
  assert.deepEqual(ids(estimateCost({lines:[{item:'door',qty:1,unit:'each'}]},small)),['x'],'a priced door removes the gap it covers');
});

test('the same takeoff always gives the same estimate, in any line order',()=>{
  const lines=[{item:'beam',label:'B',qty:12.3456,unit:'bf'},{item:'door',label:'D',qty:3,unit:'each'},{item:'beam',label:'B2',qty:0.1,unit:'bf'}];
  const a=estimateCost({lines},small),b=estimateCost({lines:structuredClone(lines)},small),c=estimateCost({lines:[...lines].reverse()},small);
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  assert.deepEqual([a.low,a.typical,a.high],[c.low,c.typical,c.high]);
  const p=house();assert.equal(JSON.stringify(estimateCost(takeoffFromBuilt(p,build(p)),table)),JSON.stringify(estimateCost(takeoffFromBuilt(p,build(p)),table)));
});

test('a price table that cannot be traced to a source is refused',()=>{
  const ok=structuredClone(raw);
  const noSource=structuredClone(ok);noSource.records[0].source_ids=['nowhere'];assert.throws(()=>priceTable(noSource),/no recorded source/);
  const unordered=structuredClone(ok);unordered.records[0].low=unordered.records[0].high+1;assert.throws(()=>priceTable(unordered),/low, typical, high/);
  assert.throws(()=>priceTable({currency:'EUR',records:[],sources:[]}),/not usable/);assert.throws(()=>priceTable(null),/not usable/);
});

test('the takeoff reads the builder\'s quantities: panels by volume bought, beams, posts, framing, drywall, plywood',()=>{
  const st=starters.find(s=>s.id==='cabin'),p=st.project(),b=build(p),q=b.quantities,t=takeoffFromBuilt(p,b),line=id=>t.lines.find(l=>l.item===id);
  assert.equal(t.complete,true);
  const volume=b.model.stocks.reduce((n,s)=>n+s.width*s.length*s.thickness,0)/1728;
  assert.ok(Math.abs(line('clt_panel').qty-volume)<1e-9);assert.equal(line('clt_panel').unit,'ft3');assert.equal(line('clt_panel').detail,b.model.stocks.length+' panels');
  if(q.timber.beamVolumeIn3)assert.ok(Math.abs(line('glulam_beam').qty-q.timber.beamVolumeIn3/144)<1e-9);
  if(q.timber.postVolumeIn3)assert.ok(Math.abs(line('timber_post').qty-q.timber.postVolumeIn3/144)<1e-9);
  assert.ok(Math.abs(line('framing_2x4').qty-q.framing.volumeIn3/5.25/12)<1e-9);
  assert.ok(Math.abs(line('drywall_half').qty-2*q.framing.partitionAreaFt2)<1e-9,'both faces of the stud walls');
  assert.ok(Math.abs(line('plywood_spline').qty-q.totals.splineAreaFt2)<1e-9);
  assert.ok(t.lines.every(l=>l.qty>0&&l.unit&&l.label),'every line has a quantity, unit and name');
});

test('an estimate of a real house prices what the table can and moves with the design',()=>{
  const p=house(),b=build(p),e=estimateBuilt(p,b,table);
  assert.equal(e.complete,true);assert.ok(e.typical>0&&e.low<=e.typical&&e.typical<=e.high);
  assert.equal(estimateBuilt(p,b,table),e,'kept per built house');assert.equal(estimateBuilt(p,null,table),null);assert.equal(estimateBuilt(p,b,null),null);
  const clt=e.lines.find(l=>l.item==='clt_panel');assert.ok(Math.abs(clt.low-clt.qty*42)<1,'panels at $42 per cubic foot low');assert.ok(Math.abs(clt.high-clt.qty*44)<1);assert.equal(clt.confidence,'low');
  const sum=k=>Math.round(e.lines.reduce((n,l)=>n+l[k],0)*100)/100;assert.deepEqual([e.low,e.typical,e.high],[sum('low'),sum('typical'),sum('high')]);
  const longer=house({length:432}),e2=estimateBuilt(longer,build(longer),table);
  assert.ok(e2.typical>e.typical*1.2,'a longer house costs more: '+e.typical+' to '+e2.typical);
  const taller=house({storyHeights:[120]}),e3=estimateBuilt(taller,build(taller),table);assert.ok(e3.typical!==e.typical);
});

test('stairs are counted but have no sourced price, so they are listed and left out of the totals',()=>{
  const p=starters.find(s=>s.id==='family').project(),e=estimateBuilt(p,build(p),table);
  const stairs=e.unpriced.find(u=>u.item==='stairs');assert.ok(stairs&&stairs.qty>=1&&stairs.reason==='No sourced price.');
  assert.ok(!e.lines.some(l=>l.item==='stairs'));
  const sum=e.lines.reduce((n,l)=>n+l.typical,0);assert.ok(Math.abs(sum-e.typical)<0.02);
});

test('doors, windows and garage doors are priced by kind, width and the wall they sit in',()=>{
  let p=house();const base=takeoffFromBuilt(p,build(p));assert.ok(!base.lines.some(l=>/door|window/.test(l.item)));
  const add=(kind,point,level=1)=>{p=applyBuilderCommand(p,{type:'addOpening',level,kind,point});};
  add('door',[100,0]);add('double_door',[200,0]);add('window',[100,192]);add('window',[200,192]);add('garage_door',[288,96]);
  p=applyBuilderCommand(p,{type:'addWall',level:1,a:[96,24],b:[96,168]});add('door',[96,96]);
  const t=takeoffFromBuilt(p,build(p)),line=id=>t.lines.find(l=>l.item===id);
  assert.equal(line('door_exterior').qty,1);assert.equal(line('door_double_exterior').qty,1);assert.equal(line('garage_door_single').qty,1);
  assert.equal(line('door_interior')?.qty,1,'a door in an inside wall is an inside door');
  const windows=getFloor(p,1).openings.filter(o=>o.kind==='window');assert.equal(windows.length,2);
  assert.ok(Math.abs(line('window').qty-windows.reduce((n,o)=>n+o.width*o.height/144,0))<1e-9);assert.equal(line('window').unit,'ft2');
  const wide=applyBuilderCommand(p,{type:'setOpening',level:1,id:getFloor(p,1).openings.find(o=>o.kind==='garage_door').id,patch:{width:192}});
  const tw=takeoffFromBuilt(wide,build(wide));assert.equal(tw.lines.find(l=>l.item==='garage_door_double')?.qty,1,'a 16 ft door is a double');assert.ok(!tw.lines.some(l=>l.item==='garage_door_single'));
  const e=estimateCost(t,table);for(const id of ['door_exterior','door_double_exterior','garage_door_single','door_interior','window'])assert.ok(e.lines.some(l=>l.item===id),id+' is priced');
});

test('a painted outside wall adds drywall for its inside face; a wood wall does not',()=>{
  const p=house(),b=build(p),wall=getFloor(p,1).walls.find(w=>w.source==='exterior');
  assert.equal(paintedOutsideDrywallFt2(p,b),0);
  const painted=applyBuilderCommand(p,{type:'setWall',level:1,id:wall.id,patch:{finish:'painted'}}),pb=build(painted);
  const len=Math.hypot(wall.b[0]-wall.a[0],wall.b[1]-wall.a[1])/12,ft2=paintedOutsideDrywallFt2(painted,pb);
  assert.ok(ft2>len*8&&ft2<len*10,'about the wall length times its 9 ft height: '+ft2);
  assert.ok(takeoffFromBuilt(painted,pb).lines.find(l=>l.item==='drywall_half').qty>=ft2-1e-9);
});

test('an estimate with panels that do not fit stock is marked incomplete rather than quietly low',()=>{
  const p=house(),b=build(p),broken={...b,quantities:{...b.quantities,clt:{...b.quantities.clt,takeoffComplete:false}}};
  const t=takeoffFromBuilt(p,broken);assert.equal(t.complete,false);assert.match(t.incompleteReason,/panel/);
  assert.equal(estimateCost(t,table).complete,false);
});

test('the words on screen: ranges round outward, changes are to the nearest hundred, dates and sources are readable',()=>{
  const e={low:32411,typical:34000,high:35520};
  assert.deepEqual(priceRange(e),{low:32000,high:36000,text:'$32,000 to $36,000'});
  assert.equal(priceRange({low:2410,typical:2500,high:2590}).text,'$2,400 to $2,600');
  assert.equal(priceDelta({typical:34000},{typical:36140}).text,'+$2,100');assert.equal(priceDelta({typical:34000},{typical:33060}).text,'−$900');assert.equal(priceDelta({typical:34000},{typical:34040}),null);
  assert.equal(retrievedText('2026-10-06'),'October 6, 2026');
  const p=house(),e2=estimateBuilt(p,build(p),table),src=priceSources(e2,table);
  assert.equal(src.length,e2.lines.length);assert.ok(src.every(s=>s.sources.length&&s.sources.every(x=>/^https:\/\//.test(x.url)&&x.publisher&&x.retrieved)));
  const words=JSON.stringify([priceRange(e2),e2.lines.map(l=>l.label+(l.detail??'')),e2.unpriced,e2.notIncluded]);assert.ok(!/null|undefined|NaN/.test(words),'no raw values reach the owner');
});

test('pricing never changes the takeoff, and every starter gets the same estimate from a fresh build, with lines that add up',()=>{
  for(const st of starters){
    const p=st.project(),b=build(p),before=structuredClone(b.quantities),e=estimateCost(takeoffFromBuilt(p,b),table);
    assert.deepEqual(b.quantities,before,st.id+': the takeoff is read, never changed');
    assert.deepEqual(estimateCost(takeoffFromBuilt(p,build(st.project())),table),e,st.id+': deterministic across builds');
    assert.equal(e.complete,true,st.id);assert.ok(e.lines.length>0&&e.low>0,st.id);
    for(const l of e.lines)assert.ok(l.low<=l.typical&&l.typical<=l.high&&Math.abs(l.low-Math.round(l.qty*l.unitLow*100)/100)<0.011,st.id+' '+l.item);
    for(const k of ['low','typical','high'])assert.ok(Math.abs(e[k]-e.lines.reduce((n,l)=>n+l[k],0))<0.02,st.id+' '+k+' adds up');
    assert.ok(!e.lines.some(l=>e.unpriced.some(u=>u.item===l.item)),st.id+': an item is priced or unpriced, never both');
  }
});

test('a wall\'s look moves the estimate: a painted bearing wall is priced as studs and drywall, a wood one as panels',()=>{
  const p=applyBuilderCommand(house(),{type:'addWall',level:1,a:[144,0],b:[144,192]}),id=getFloor(p,1).walls.find(w=>w.source!=='exterior').id;
  const look=finish=>{const q=applyBuilderCommand(p,{type:'setWall',level:1,id,patch:{finish,bearing:'candidate'}}),b=build(q);return {wall:getFloor(q,1).walls.find(w=>w.id===id),e:estimateBuilt(q,b,table),t:takeoffFromBuilt(q,b)};};
  const wood=look('wood'),painted=look('painted'),qty=(x,item)=>x.t.lines.find(l=>l.item===item)?.qty??0;
  assert.equal(wood.wall.construction,'clt');assert.equal(painted.wall.construction,'framed');assert.equal(painted.wall.bearing,'candidate');
  assert.equal(qty(wood,'framing_2x4'),0);assert.ok(qty(painted,'framing_2x4')>0&&qty(painted,'drywall_half')>0,'studs and both faces of drywall');
  assert.ok(qty(painted,'clt_panel')<qty(wood,'clt_panel'),'fewer panels bought');
  assert.notEqual(painted.e.typical,wood.e.typical);
});
