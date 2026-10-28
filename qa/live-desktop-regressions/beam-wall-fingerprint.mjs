// Same-house proof for the beam-wall migration (one stored form for beams). Run it on two checkouts and diff, e.g.
// against an archive of cc73d86 (visualizer, data and qa):
//   node beam-wall-fingerprint.mjs /path/to/base-checkout > base.txt; node beam-wall-fingerprint.mjs > now.txt; diff base.txt now.txt
// Houses: every starter (and its L and stepped shapes), every qa/rebuild and fixtures document (as a builder import and
// as a legacy shell), and the beam-wall corpus in fixtures/beam-walls (old documents with walls built as beams; written
// by beam-wall-corpus.mjs). Each house is loaded the way the app loads it (parseBuilderProject) and built. Lines:
//   qty      quantities (CLT, framing, timber, openings, stairs), rounded to 1e-6
//   price    the approximate cost (low / typical / high) from data/pricing-approx.json
//   clt      every CLT solid: application, bounds and volume (ids left out), rounded to 1e-4
//   members  every framing and timber solid: application, role, material, bounds and volume (ids left out)
//   stocks   the packed panel stock (sizes, cut counts, piece sizes)
//   rooms    every floor's rooms: id, name, use and outline
//   exact    the raw model hash (as floors-fingerprint.mjs): ids and orderings included
//   auto     the automatic construction: buildable, its quantities and rooms (FAST=1 skips it)
// DETAIL=<house> prints that house's normalized members and CLT solids instead.
import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';
const root=path.resolve(process.argv[2]??new URL('../..',import.meta.url).pathname),V=root+'/visualizer/';
const here=path.dirname(new URL(import.meta.url).pathname);
const {starters,starterProject}=await import(V+'builder-starters.mjs');
const {parseBuilderProject}=await import(V+'builder-model.mjs');
const {buildBuilderProject}=await import(V+'builder-build.mjs');
const {autoBuild}=await import(V+'builder-autobuild.mjs');
const {fitShape}=await import(V+'builder-resize.mjs');
const {build,loadState}=await import(V+'model.mjs');
const {priceTable,estimateBuilt}=await import(V+'builder-pricing.mjs');
const catalog=JSON.parse(fs.readFileSync(root+'/data/panels.json')).records,joints=JSON.parse(fs.readFileSync(V+'joints.json')),spans=JSON.parse(fs.readFileSync(root+'/data/span_tables.json'));
const table=priceTable(JSON.parse(fs.readFileSync(root+'/data/pricing-approx.json')));
const h=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,16);
const r=(v,q)=>typeof v==='number'?Math.round(v/q)*q+0:v;
const round=(v,q)=>Array.isArray(v)?v.map(x=>round(x,q)):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,round(x,q)])):r(v,q);
const pick=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o?.[k]??null]));
function qty(b){const q=b.quantities;return round({
  clt:pick(q.clt,['installedFt2','purchasedFt2','stockCount','partialStockCount','pieceCount','cutCount','physicalVolumeIn3','takeoffComplete']),
  framing:pick(q.framing,['partitionAreaFt2','wallLengthFt','studCount','plateCount','memberCount','volumeIn3']),
  timber:pick(q.timber,['beamCount','postCount','memberCount','volumeIn3','beamVolumeIn3','postVolumeIn3']),
  openings:pick(q.openings,['count','panelCutCount','cutoutFt2','headerCount','glulamHeaderCount','framingHeaderCount','glulamHeaderVolumeIn3']),
  stairs:q.stairs.length,splineAreaFt2:q.totals?.splineAreaFt2??null},1e-6);}
const bounds=p=>{const v=p.vertices??[];return ['x','y','z'].flatMap((_,i)=>[Math.min(...v.map(q=>q[i])),Math.max(...v.map(q=>q[i]))]);};
const isClt=p=>!['generic_timber','glulam','framing'].includes(p.material)&&!['stud','plate','header','beam','post'].includes(p.memberRole)&&!['beam','column'].includes(p.application);
const solid=p=>round({application:p.application,role:p.memberRole??null,material:p.material??null,bounds:bounds(p),volume:p.volumeIn3},1e-4);
const sorted=list=>list.map(x=>JSON.stringify(x)).sort();
const clts=b=>sorted(b.solids.parts.filter(isClt).map(solid)),members=b=>sorted(b.solids.parts.filter(p=>!isClt(p)).map(solid));
const stocks=b=>sorted(b.model.stocks.map(s=>round({layup:s.layup,sku:s.sku,width:s.width,length:s.length,cuts:s.cuts,pieces:s.assignments.map(a=>[a.width,a.length]).sort()},1e-4)));
const rooms=p=>p.architecture.floors.map(f=>f.rooms.map(x=>({id:x.id,name:x.name,use:x.use??null,polygon:x.polygon})));
const strip=m=>({pieces:m.pieces,seams:m.seams,totals:m.totals,supports:m.supports?.members?.length});
const out=[],houses=[];
const add=(name,label,fn)=>{try{out.push(name+' '+label+' '+fn());}catch(e){out.push(name+' '+label+' ERR '+String(e.message).slice(0,100));}};
for(const s of starters){const p=starterProject(s.id);houses.push(['starter-'+s.id,p]);for(const k of ['l','stepped'])try{houses.push(['starter-'+s.id+'-'+k,fitShape(p,k).project]);}catch{out.push('starter-'+s.id+'-'+k+' SHAPE-ERR');}}
for(const dir of [root+'/qa/rebuild',root+'/qa/live-desktop-regressions/fixtures',here+'/fixtures/beam-walls'])if(fs.existsSync(dir))for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
  const text=fs.readFileSync(dir+'/'+f,'utf8'),beams=dir.endsWith('beam-walls');
  try{houses.push([(beams?'beam-walls-':'import-')+f,parseBuilderProject(text)]);}catch(e){out.push((beams?'beam-walls-':'import-')+f+' PARSE-ERR '+e.message.slice(0,100));}
  if(!beams)add('legacy-'+f,'exact',()=>h(strip(build(loadState(text),catalog,joints))));
}
for(const [name,p] of houses){
  if(process.env.DETAIL&&process.env.DETAIL!==name)continue;
  let b;try{b=buildBuilderProject(p,catalog,joints);}catch(e){out.push(name+' BUILD-ERR '+e.message.slice(0,100));continue;}
  if(process.env.DETAIL){console.log(['members',...members(b),'clt',...clts(b),'qty',JSON.stringify(qty(b))].join('\n'));process.exit(0);}
  add(name,'qty',()=>JSON.stringify(qty(b)));
  add(name,'price',()=>{const e=estimateBuilt(p,b,table);return [e.low,e.typical,e.high].join(' / ');});
  add(name,'clt',()=>h(clts(b)));
  add(name,'members',()=>members(b).length+' '+h(members(b)));
  add(name,'stocks',()=>h(stocks(b)));
  add(name,'rooms',()=>h(rooms(p)));
  add(name,'exact',()=>h(strip(b.model)));
  if(!process.env.FAST)add(name,'auto',()=>{const a=autoBuild(p,catalog,joints,spans);return h({b:a.buildable,q:a.built?qty(a.built):null,rooms:rooms(a.project),members:a.built?members(a.built):null});});
}
console.log(out.join('\n'));
