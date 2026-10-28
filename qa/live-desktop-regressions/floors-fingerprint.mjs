// Identical-build proof for per-floor outlines: run it on two checkouts and diff the output, e.g. against an archive of
// the branch merged in (visualizer, data, qa/rebuild and qa/live-desktop-regressions/fixtures):
//   node floors-fingerprint.mjs /path/to/base-checkout > base.txt; node floors-fingerprint.mjs > now.txt; diff base.txt now.txt
// Houses named "-startFloor" have a balcony over rooms; their railing (in -look) now follows the model's open edges.
// Every starter (box, L, stepped, balcony over rooms), every retained import and legacy file: model pieces, seams,
// totals, guards, support domains and the automatic construction, hashed. FAST=1 skips the automatic construction.
import fs from 'node:fs';import crypto from 'node:crypto';import path from 'node:path';
const root=path.resolve(process.argv[2]??new URL('../..',import.meta.url).pathname),V=root+'/visualizer/';
const {starters,starterProject}=await import(V+'builder-starters.mjs');
const {applyBuilderCommand,parseBuilderProject,createBuilderProject}=await import(V+'builder-model.mjs');
const {buildBuilderProject}=await import(V+'builder-build.mjs');
const {autoBuild}=await import(V+'builder-autobuild.mjs');
const {fitShape,changeShell}=await import(V+'builder-resize.mjs');
const {build,loadState}=await import(V+'model.mjs');
const {createSupportContext}=await import(V+'support-context.mjs');
const look=fs.existsSync(V+'builder-look-parts.mjs')?await import(V+'builder-look-parts.mjs'):null;
const catalog=JSON.parse(fs.readFileSync(root+'/data/panels.json')).records,joints=JSON.parse(fs.readFileSync(V+'joints.json')),spans=JSON.parse(fs.readFileSync(root+'/data/span_tables.json'));
const h=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0,16);
const strip=m=>({pieces:m.pieces,seams:m.seams,totals:m.totals,guards:m.guardOutlines,recess:m.recess,supports:m.supports?.members?.length,review:m.review});
const ctx=s=>{const c=createSupportContext(s);return {f:c.floorDomains,o:c.occupiedDomains,r:c.roofDomains};};
const out=[];const add=(name,fn)=>{try{out.push(name+' '+h(fn()));}catch(e){out.push(name+' ERR '+e.message.slice(0,80));}};
const houses=[];
for(const s of starters){const p=starterProject(s.id);houses.push(['starter-'+s.id,p]);
 for(const k of ['l','stepped'])try{houses.push(['starter-'+s.id+'-'+k,fitShape(p,k).project]);}catch(e){out.push('starter-'+s.id+'-'+k+' SHAPE-ERR');}
 if(p.shell.storyHeights.length>1&&p.shell.recess.front){const sh=structuredClone(p.shell);sh.recess.front={...sh.recess.front,startFloor:2,balconyFloor:2};try{houses.push(['starter-'+s.id+'-balcony-startFloor',changeShell(p,sh).project]);}catch(e){out.push('starter-'+s.id+'-balcony ERR '+e.message);}}
}
for(const dir of [root+'/qa/rebuild',root+'/qa/live-desktop-regressions/fixtures'])if(fs.existsSync(dir))for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
 const text=fs.readFileSync(dir+'/'+f,'utf8');
 try{houses.push(['import-'+f,parseBuilderProject(text)]);}catch(e){out.push('import-'+f+' PARSE-ERR');}
 add('legacy-'+f,()=>strip(build(loadState(text),catalog,joints)));
}
for(const [name,p] of houses){
 add(name+'-build',()=>strip(buildBuilderProject(p,catalog,joints).model));
 add(name+'-context',()=>ctx(p.shell));
 if(look)add(name+'-look',()=>{const g=look.lookGeometry(p,buildBuilderProject(p,catalog,joints));return Object.fromEntries(Object.entries(g).map(([k,v])=>[k,Array.isArray(v)?v.map(x=>({...x,solid:undefined})):v]));});
 if(!process.env.FAST)add(name+'-auto',()=>{const r=autoBuild(p,catalog,joints,spans);return {b:r.buildable,s:r.project.shell,a:r.project.architecture,m:strip(r.built?.model??{})};});
}
console.log(out.join('\n'));
