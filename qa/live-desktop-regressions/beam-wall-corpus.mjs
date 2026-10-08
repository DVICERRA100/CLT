// Writes the beam-wall corpus: saved houses whose walls are built as beams (beam on posts, beam on CLT ends, mixed,
// an outside wall replaced by a beam), the stored form that the parse-time migration now converts. It needs a checkout
// whose wall model still accepts those constructions (cc73d86 or earlier):
//   node beam-wall-corpus.mjs /path/to/old-checkout [out-dir]
// The documents are committed in fixtures/beam-walls; beam-wall-fingerprint.mjs compares them across checkouts.
import fs from 'node:fs';import path from 'node:path';
const root=path.resolve(process.argv[2]),V=root+'/visualizer/',out=path.resolve(process.argv[3]??new URL('./fixtures/beam-walls',import.meta.url).pathname);
const {createBuilderProject,applyBuilderCommand,getFloor,serializeBuilderProject}=await import(V+'builder-model.mjs');
const {starterProject}=await import(V+'builder-starters.mjs');
const {defaults}=await import(V+'model.mjs');
const shell=patch=>({...structuredClone(defaults),...patch});
const cmd=(p,c)=>applyBuilderCommand(p,c);
const near=(a,b)=>Math.abs(a-b)<1e-6;
const wallAt=(p,level,a,b)=>getFloor(p,level).walls.find(w=>w.source!=='exterior'&&[w.a,w.b].every(q=>[a,b].some(r=>near(q[0],r[0])&&near(q[1],r[1]))));
const add=(p,level,a,b)=>{p=cmd(p,{type:'addWall',level,a,b});return [p,wallAt(p,level,a,b).id];};
const set=(p,level,id,patch)=>cmd(p,{type:'setWall',level,id,patch});
// The Builder-view chip: set the construction (load-bearing unless studs), then lock it.
const chip=(p,level,id,construction)=>set(set(p,level,id,{construction,bearing:construction==='framed'?'nonbearing':'candidate'}),level,id,{locked:true});
const two=()=>createBuilderProject(shell({storyHeights:[108,108]})),one=()=>createBuilderProject(shell({}));
const interiorOn=(p,level,axis,at)=>getFloor(p,level).walls.find(w=>w.source!=='exterior'&&!w.open&&(axis==='x'?near(w.a[0],w.b[0])&&near(w.a[0],at):near(w.a[1],w.b[1])&&near(w.a[1],at)));
const houses={};
{let [p,id]=add(two(),1,[4.125,108],[355.875,108]);[p]=add(p,1,[180,108],[180,211.875]);houses['full-line-posts-locked']=chip(p,1,id,'beam_posts');}
{let [p,id]=add(two(),1,[4.125,108],[355.875,108]);houses['full-line-clt-ends-locked']=chip(p,1,id,'beam_clt');}
{let [p,id]=add(two(),1,[24,108],[216,108]);houses['partial-posts-unlocked']=set(p,1,id,{construction:'beam_posts',bearing:'candidate'});}
{let [p,id]=add(two(),1,[4.125,108],[355.875,108]);p=cmd(p,{type:'splitWall',level:1,id,t:.5});for(const w of getFloor(p,1).walls.filter(w=>w.source==='drawn'))p=set(p,1,w.id,{construction:'beam_posts',bearing:'candidate'});houses['split-full-line-posts']=p;}
{let [p]=add(two(),1,[24,108],[216,108]);[p]=add(p,1,[120,4.125],[120,108]);for(const w of getFloor(p,1).walls.filter(w=>w.source==='drawn'&&near(w.a[1],108)&&near(w.b[1],108)))p=set(p,1,w.id,{construction:'beam_posts',bearing:'candidate'});houses['split-partial-line-posts']=p;}
{let [p,id]=add(one(),1,[24,108],[216,108]);houses['roof-partial-posts']=chip(p,1,id,'beam_posts');}
{let [p,id]=add(one(),1,[180,4.125],[180,211.875]);houses['roof-full-line-posts']=chip(p,1,id,'beam_posts');}
{let [p,id]=add(one(),1,[24,108],[216,108]);houses['roof-partial-clt-ends']=chip(p,1,id,'beam_clt');}
{let [p,id]=add(two(),1,[4.125,108],[355.875,108]);houses['nonbearing-full-line-posts']=set(p,1,id,{construction:'beam_posts'});}
{let [p,id]=add(two(),1,[24,108],[216,108]);houses['nonbearing-partial-clt-ends']=set(p,1,id,{construction:'beam_clt'});}
{let [p,id]=add(two(),1,[4.125,108],[355.875,108]);p=set(p,1,id,{construction:'mixed',bearing:'candidate',segments:[{t0:0,t1:.4,construction:'clt'},{t0:.4,t1:.7,construction:'beam_posts'},{t0:.7,t1:1,construction:'framed'}]});houses['mixed-full-line']=set(p,1,id,{locked:true});}
{let [p,id]=add(two(),1,[24,108],[216,108]);houses['mixed-partial-default']=chip(p,1,id,'mixed');}
{const p=one(),w=getFloor(p,1).walls.find(w=>w.source==='exterior'&&w.a[0]===0&&w.b[0]===0);houses['exterior-posts']=set(p,1,w.id,{construction:'beam_posts'});}
{let [p,id]=add(two(),1,[24,108],[216,108]);p=cmd(p,{type:'addOpening',level:1,kind:'door',point:[120,108]});houses['door-on-beam-wall']=chip(p,1,id,'beam_posts');}
{const p=starterProject('family');houses['family-kitchen-wall-posts']=chip(p,1,interiorOn(p,1,'x',260).id,'beam_posts');}
{const p=starterProject('family');houses['family-upstairs-wall-posts']=chip(p,2,interiorOn(p,2,'y',150).id,'beam_posts');}
{const p=starterProject('ranch');houses['ranch-living-wall-clt-ends']=chip(p,1,interiorOn(p,1,'x',240).id,'beam_clt');}
{const p=starterProject('carriage');houses['carriage-garage-wall-posts']=chip(p,1,interiorOn(p,1,'x',168).id,'beam_posts');}
fs.mkdirSync(out,{recursive:true});
for(const [name,p] of Object.entries(houses)){
  fs.writeFileSync(path.join(out,name+'.json'),serializeBuilderProject(p)+'\n');
  console.log(name,p.architecture.floors.flatMap(f=>f.walls.filter(w=>!['framed','clt'].includes(w.construction)).map(w=>f.level+'/'+w.id+':'+w.construction+':'+w.bearing+(w.locked?':locked':''))).join(' '));
}
