// The approximate price dataset: every number traces to a recorded public source, and the file validates against its schema.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url)));
const data=read('../data/pricing-approx.json'),schema=read('../schemas/pricing-approx.json'),panels=read('../data/panels.json');

// A small JSON Schema checker for the keywords this schema uses (the Python test runs the full jsonschema validator).
function check(value,s,path='$',errors=[]){
  const types=[].concat(s.type??[]);
  const kind=v=>v===null?'null':Array.isArray(v)?'array':Number.isInteger(v)?'integer':typeof v;
  if(types.length&&!types.some(t=>t===kind(value)||t==='number'&&kind(value)==='integer'))return errors.push(path+': expected '+types.join('|')+' got '+kind(value)),errors;
  if(s.enum&&!s.enum.includes(value))errors.push(path+': '+value+' not in enum');
  if(typeof value==='string'){if(s.pattern&&!new RegExp(s.pattern).test(value))errors.push(path+': does not match '+s.pattern);if(s.minLength&&value.length<s.minLength)errors.push(path+': too short');}
  if(typeof value==='number'){if(s.exclusiveMinimum!==undefined&&!(value>s.exclusiveMinimum))errors.push(path+': not above '+s.exclusiveMinimum);if(s.minimum!==undefined&&value<s.minimum)errors.push(path+': below minimum');}
  if(Array.isArray(value)){if(s.minItems&&value.length<s.minItems)errors.push(path+': too few items');if(s.items)value.forEach((v,i)=>check(v,s.items,path+'['+i+']',errors));}
  if(value&&typeof value==='object'&&!Array.isArray(value)){
    for(const k of s.required??[])if(!(k in value))errors.push(path+': missing '+k);
    for(const k of Object.keys(value)){if(s.properties?.[k])check(value[k],s.properties[k],path+'.'+k,errors);else if(s.additionalProperties===false)errors.push(path+': unexpected '+k);}
  }
  return errors;
}
const median=a=>{const s=[...a].sort((x,y)=>x-y),n=s.length;return n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2;};
const r4=v=>Math.round(v*1e4)/1e4;

test('the schema is a draft 2020-12 schema and the price data validates against it',()=>{
  assert.equal(schema.$schema,'https://json-schema.org/draft/2020-12/schema');
  assert.deepEqual(check(data,schema),[]);
  // The checker must be able to fail: a record with no source and an http link are rejected.
  const bad=structuredClone(data);delete bad.records[0].source_ids;bad.sources[0].url='http://example.com';
  assert.ok(check(bad,schema).length>=2);
});

test('every price is a low, typical, high range derived from its recorded observations',()=>{
  assert.ok(data.records.length>=10);
  const ids=new Set();
  for(const r of data.records){
    assert.ok(!ids.has(r.id),'duplicate price '+r.id);ids.add(r.id);
    assert.ok(r.low<=r.typical&&r.typical<=r.high,r.id+' range is ordered');
    const unit=r.observations.map(o=>{assert.ok(Math.abs(o.unit_price_usd-r4(o.price_usd/o.quantity))<=1.5e-4,r.id+': unit price is price over quantity');return o.unit_price_usd;});
    assert.ok(Math.abs(r.low-Math.min(...unit))<=1.5e-4,r.id+' low is the cheapest observation');
    assert.ok(Math.abs(r.high-Math.max(...unit))<=1.5e-4,r.id+' high is the dearest observation');
    assert.ok(Math.abs(r.typical-median(unit))<=1.5e-4,r.id+' typical is the median');
    assert.deepEqual([...new Set(r.observations.map(o=>o.source_id))].sort(),[...r.source_ids].sort(),r.id+' lists the sources of its observations');
  }
});

test('every source is a public https page with a retrieval date, and every source is used',()=>{
  const ids=new Set(data.sources.map(s=>s.id));assert.equal(ids.size,data.sources.length,'unique source ids');
  const used=new Set(data.records.flatMap(r=>[...r.source_ids,...(r.cross_check_source_ids??[])]));
  for(const s of data.sources){
    assert.ok(/^https:\/\//.test(s.url),s.id+' link');assert.ok(new URL(s.url).hostname.includes('.'),s.id+' host');
    assert.ok(s.retrieved<=data.retrieved&&s.retrieved>='2026-01-01',s.id+' retrieval date');
    assert.ok(used.has(s.id),s.id+' is not used by any price');
  }
  for(const r of data.records)for(const id of [...r.source_ids,...(r.cross_check_source_ids??[])])assert.ok(ids.has(id),r.id+' cites an unknown source '+id);
  assert.ok(data.sources.some(s=>s.source_type==='industry_report'),'the panel price is an industry report');
});

test('the price file is honest: approximate, no regional multiplier, unsourced items listed, panels still unpriced',()=>{
  assert.match(data.label,/Approximate/);assert.match(data.label,/not a quote/);
  assert.match(data.region,/No regional multiplier/);
  const clt=data.records.find(r=>r.id==='clt_panel');
  assert.equal(clt.confidence,'low');assert.ok(clt.source_ids.every(id=>data.sources.find(s=>s.id===id).source_type==='industry_report'));
  assert.match(clt.scope,/Sterling.s own price is not public/);
  assert.ok(data.not_priced.length>=5);for(const id of ['stairs','connectors','delivery','crane_install','foundation'])assert.ok(data.not_priced.some(n=>n.id===id),id+' is listed as not priced');
  // The nine core datasets keep their null prices: the approximation lives only in this file.
  assert.ok(panels.records.every(r=>r.price_usd===null));
  assert.ok(!/approv|availab/i.test(JSON.stringify(data.records.map(r=>r.scope))),'no approval or availability claims');
});
