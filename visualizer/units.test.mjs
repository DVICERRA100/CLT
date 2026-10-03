import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseArchitectural,formatArchitectural,formatArchitecturalInput,parseInches,formatInches} from './units.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(b)),`${a} != ${b}`);

test('architectural spellings, primes and explicit units convert to canonical inches',()=>{
  for(const text of ['30\'6"','30′6″','30 ft 6 in','30ft6in','30 feet 6 inches','30 FOOT 6 INCH','30\' 6','30.5 ft','30 1/2 feet','366 in','366"','366″'])assert.equal(parseArchitectural(text),366,text);
  assert.equal(parseArchitectural('30'),360);assert.equal(parseArchitectural('30.5'),366);assert.equal(parseArchitectural('.5'),6);assert.equal(parseArchitectural('6 in'),6);assert.equal(parseArchitectural('  +30′ 6″  '),366);assert.equal(parseArchitectural('-30′ 6″'),-366);assert.equal(parseArchitectural('−30 ft 6 in'),-366);
});

test('proper/mixed/Unicode fractions and inch carry are supported',()=>{
  for(const text of ['30\' 6 1/2"','30′ 6½″','30ft6 1⁄2in'])assert.equal(parseArchitectural(text),366.5);
  assert.equal(parseArchitectural('1/2 ft'),6);assert.equal(parseArchitectural('1 3/4 ft'),21);assert.equal(parseArchitectural('3/2 in'),1.5);assert.equal(parseArchitectural('½ in'),.5);near(parseArchitectural('1/3 in'),1/3);
  assert.equal(parseArchitectural('30\' 12"'),372);assert.equal(parseArchitectural('0\' 24 1/4"'),24.25);assert.equal(formatArchitectural(372),'31′ 0″');assert.equal(formatArchitectural(11.999,{precision:2}),'1′ 0″');
});

test('malformed dimensions and embedded signs fail with useful input hints',()=>{
  for(const text of ['', ' ', 'NaN', 'Infinity', '-Infinity', '1e3', '30ft-6in', '30\' +6"', '--30', '+-30', '30..5', '30foo', 'ft30', '30ft6in7in', '30ft6ft', '3/0 in', '3 1/0 in', '3 4/3 in', '3//4', '3/4/5', '30 6', '30mm', '30°','30in6ft'])assert.throws(()=>parseArchitectural(text),/feet and inches|finite|denominator|proper fraction/,text);
  assert.throws(()=>parseArchitectural(null));assert.throws(()=>parseArchitectural('30',{bareUnit:'meters'}));assert.throws(()=>formatArchitectural(NaN));assert.throws(()=>formatArchitectural(Infinity));assert.throws(()=>formatArchitectural(12,{precision:16}));
});

test('zero, negative dimensions and signed delta formatting retain their signs',()=>{
  assert.equal(formatArchitectural(0),'0′ 0″');assert.equal(formatArchitectural(-18),'−1′ 6″');assert.equal(formatArchitectural(18,{signed:true}),'+1′ 6″');assert.equal(formatArchitectural(-18,{signed:true}),'−1′ 6″');assert.equal(formatArchitecturalInput(-18),'-1\' 6"');assert.ok(Object.is(parseArchitectural(formatArchitecturalInput(-0)),-0));
});

test('input formatting round-trips exact binary64 canonical values without fraction rounding',()=>{
  const values=[0,-0,1,-1,.1,.2,1/3,366.3333333333333,359.99999999999994,360.00000000000006,12.000000000000002,11.999999999999998,108.00000000000001,4.125,6.875,9.625,1e-10,1e-100,Number.MIN_VALUE,1e20,1e100,Number.MAX_VALUE,-Number.MAX_VALUE];
  let seed=92731;for(let i=0;i<150;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;values.push(48+seed/4294967296*1152,108+(i-75)*.65,.125+(seed%1000)/100000);}
  for(const inches of values){const text=formatArchitecturalInput(inches);assert.ok(Object.is(parseArchitectural(text),inches),`${inches} -> ${text} -> ${parseArchitectural(text)}`);assert.ok(Object.is(parseArchitectural(formatArchitectural(inches)),inches),`display changed ${inches}`);}
  assert.equal(formatArchitecturalInput(366.5),'30\' 6.5"');assert.equal(formatArchitecturalInput(.125),'0\' 0.125"');
});

test('small dimensions stay in inches and optional precision affects display only',()=>{
  assert.equal(parseInches('0.125'),.125);assert.equal(parseInches('1/8'),.125);assert.equal(parseInches('3/4 in'),.75);assert.equal(formatInches(4.125),'4.125″');assert.equal(formatInches(.125,{precision:2}),'0.13″');assert.equal(formatInches(-.125,{signed:true}),'−0.125″');assert.equal(parseArchitectural('30',{bareUnit:'inches'}),30);
  assert.equal(formatArchitectural(366.123456,{precision:3}),'30′ 6.123″');assert.equal(formatArchitecturalInput(366.123456),'30\' 6.123456"');
});
