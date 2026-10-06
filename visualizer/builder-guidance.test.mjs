import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {sweepSlider,roundSlider,sliderGuidance} from './builder-guidance.mjs';
import {sliderSpecs,sliderSpec,applySliderPatch} from './builder-sliders.mjs';
import {sweepSliderKey,autoBuild} from './builder-autobuild.mjs';
import {starterProject} from './builder-starters.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));

// A ceiling-height slider whose cost steps up at 105″ and again at 116″, like two wall panels per stock panel.
const heightSpec=(value=108)=>({key:'height0',value,min:84,max:168,step:1,grow:true,reach:Infinity,unit:'in'});
const stepped=v=>v<=104?{panels:17,volume:17e5,buildable:true}:v<=115?{panels:22,volume:22e5,buildable:true}:{panels:24,volume:24e5,buildable:true};

test('a sweep locates every cliff to the slider step within its budget',()=>{
  const r=sweepSlider(heightSpec(),stepped,{budget:60});
  assert.ok(r.complete);assert.ok(r.evaluated<=60);
  const at=v=>r.points.find(p=>p.value===v);
  for(const [a,b] of [[104,105],[115,116]]){assert.ok(at(a)&&at(b),`samples both sides of ${a}/${b}`);assert.notEqual(at(a).panels,at(b).panels);}
  for(let v=96;v<=120;v++)assert.ok(at(v),`every step near the thumb is sampled (${v})`);
});

test('a short budget samples nearest the thumb first',()=>{
  const r=sweepSlider(heightSpec(),stepped,{budget:5});
  assert.equal(r.evaluated,5);assert.deepEqual(r.points.map(p=>p.value),[106,107,108,109,110]);assert.equal(r.complete,false);
});

test('round down goes to the largest size that needs fewer panels; round up to the largest at the same panels',()=>{
  const g=sliderGuidance(heightSpec(108),sweepSlider(heightSpec(108),stepped));
  assert.deepEqual(g.round,{down:{value:104,panelsSaved:5},up:{value:115},full:false});
  assert.equal(g.bands.find(b=>b.from<=100&&b.to>=100).rel,'less');
  assert.equal(g.bands.find(b=>b.from<=120&&b.to>=120).rel,'more');
});

test('at the top of its panel count a size is already fully used',()=>{
  const g=sliderGuidance(heightSpec(104),sweepSlider(heightSpec(104),stepped));
  assert.deepEqual(g.round,{down:null,up:{value:104},full:true});
});

test('rounding is offered only where the change is pinned to one step',()=>{
  const gappy={points:[96,100,104,106].map(value=>({value,...stepped(value)})),near:12,step:1};
  assert.deepEqual(sliderGuidance(heightSpec(106),gappy).round,{down:null,up:null,full:false},'104 and 106 differ two steps apart, and nothing above 106 was sampled');
  const r=sliderGuidance(heightSpec(106),{points:[104,105,106,117].map(value=>({value,...stepped(value)})),near:12,step:1}).round;
  assert.equal(r.down.value,104);assert.equal(r.up,null,'106 and 117 differ with steps between them');
});

test('a bump that needs more panels on the way down is passed over to the nearest size that needs fewer',()=>{
  const bump=v=>v<=90?{panels:17,volume:17e5,buildable:true}:v===91?{panels:22,volume:22e5,buildable:true}:v<=104?{panels:20,volume:20e5,buildable:true}:{panels:22,volume:22e5,buildable:true};
  assert.deepEqual(sliderGuidance(heightSpec(93),sweepSlider(heightSpec(93),bump)).round.down,{value:90,panelsSaved:3});
});

test('unbuildable sizes shade as blocked and are never offered',()=>{
  const wall=v=>v>=110?{panels:null,volume:null,buildable:false}:{panels:17,volume:17e5,buildable:true};
  const g=sliderGuidance(heightSpec(100),sweepSlider(heightSpec(100),wall));
  assert.equal(g.bands.at(-1).rel,'blocked');assert.deepEqual(g.round.up,{value:109});
  const unknown=v=>v<100?{panels:null,volume:null,buildable:null}:{panels:17,volume:17e5,buildable:true};
  assert.ok(sweepSlider(heightSpec(104),unknown).points.some(p=>p.buildable===null),'a value the solver could not try stays unknown, not unbuildable');
  assert.ok(sliderGuidance(heightSpec(104),sweepSlider(heightSpec(104),unknown)).bands.every(b=>b.rel!=='blocked'));
});

test('every slider key applies the way the app applies it',()=>{
  const p=starterProject('carriage'),keys=sliderSpecs(p.shell).map(s=>s.key);
  assert.ok(keys.includes('height0')&&keys.includes('height1')&&keys.includes('pitch')&&keys.includes('eaveOverhang'));
  assert.deepEqual(applySliderPatch(p,{height1:100}).project.shell.storyHeights,[108,100]);
  assert.equal(applySliderPatch(p,{length:372}).project.shell.length,372);
  assert.equal(sliderSpec({...p.shell,roof:'flat'},'pitch'),null);
});

test('a real house at 9′ ceilings rounds down to the last height before a panel cliff',()=>{
  const p=autoBuild(starterProject('blank'),catalog,joints,spans).project;
  const r=sweepSliderKey(p,catalog,joints,spans,'height0');
  assert.ok(r.complete&&r.points.every(x=>x.buildable===true));
  const {down}=sliderGuidance(r.spec,r).round;
  assert.ok(down&&down.value<108&&down.panelsSaved>=2);
  const there=r.points.find(x=>x.value===down.value),past=r.points.find(x=>x.value===down.value+1);
  assert.ok(there.panels<past.panels,'the suggested height is the last one before the cliff');
});

test('shorter and narrower sizes of a large two-storey house are measured, not mistaken for unbuildable',()=>{
  let p=starterProject('family');p=applySliderPatch(p,{length:720,width:360}).project;p=autoBuild(p,catalog,joints,spans).project;
  for(const key of ['length','width']){
    const r=sweepSliderKey(p,catalog,joints,spans,key);
    assert.ok(r.points.filter(x=>x.value<r.spec.value).every(x=>x.buildable===true),key+': every smaller size builds');
  }
});

test('the rounding search finds the same answers as the full sweep in far fewer builds',()=>{
  for(const value of [93,100,104,105,108,115,120]){
    let full=0,round=0;
    const a=sweepSlider(heightSpec(value),v=>{full++;return stepped(v);},{budget:200}),b=roundSlider(heightSpec(value),v=>{round++;return stepped(v);});
    assert.deepEqual(sliderGuidance(heightSpec(value),b).round,sliderGuidance(heightSpec(value),a).round,'at '+value);
    assert.ok(b.complete&&round<full/2,`at ${value}: ${round} builds vs ${full}`);
  }
});

test('the rounding search does not stride over a one-step dip to fewer panels',()=>{
  const dip=v=>v===282?{panels:42,volume:42e5,buildable:true}:v<282?{panels:52,volume:52e5,buildable:true}:{panels:43,volume:43e5,buildable:true};
  const spec={key:'width',value:288,min:120,max:480,step:3,grow:true,reach:96,unit:'in'};
  assert.deepEqual(sliderGuidance(spec,roundSlider(spec,dip)).round.down,{value:282,panelsSaved:1});
});
