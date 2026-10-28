// Valleys where two roofs that are not hips meet (a cross-gable): a beam under each valley, from the outside wall up to
// the side of the ridge beam it hangs from, with a placeholder section (size needs design), counted in the takeoff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults} from './model.mjs';
import {validateSolid} from './solid.mjs';
import {createBuilderProject} from './builder-model.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {createSupportContext} from './support-context.mjs';
import {footprintPreset,effectiveFootprint} from './footprint.mjs';
import {starterProject} from './builder-starters.mjs';
import {roofWingLayout} from './roof-wings.mjs';
import {compoundRoofLines,HIP_PLACEHOLDER_IN} from './hip-framing.mjs';
import {autoBuild} from './builder-autobuild.mjs';
import {wingDecisions} from './roof-wing-supports.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const spans=JSON.parse(fs.readFileSync(new URL('../data/span_tables.json',import.meta.url)));
const run=p=>buildBuilderProject(p,catalog,joints);
const near=(a,b,t=1e-6,m='')=>assert.ok(Math.abs(a-b)<=t,`${m} ${a} != ${b}`);
const gableL=()=>({...starterProject('ranch').shell,roof:'gable',pitch:6});
const gableT=()=>({...structuredClone(defaults),roof:'gable',pitch:7,length:480,width:336,footprint:{version:1,vertices:[[0,0],[480,0],[480,192],[312,192],[312,336],[168,336],[168,192],[0,192]],wallIds:['a','b','c','d','e','f','g','h']}});
const inside=(poly,[x,y])=>{let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const [xi,yi]=poly[i],[xj,yj]=poly[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit;}return hit||poly.some((a,i)=>{const b=poly[(i+1)%poly.length],t=Math.max(0,Math.min(1,((x-a[0])*(b[0]-a[0])+(y-a[1])*(b[1]-a[1]))/((b[0]-a[0])**2+(b[1]-a[1])**2)));return Math.hypot(x-a[0]-t*(b[0]-a[0]),y-a[1]-t*(b[1]-a[1]))<1e-6;});};
const solved=s=>{const r=autoBuild(createBuilderProject(s),catalog,joints,spans);assert.ok(r.buildable,'the house builds');return r;};
// Every valley member is a closed solid under the roof, over the house, and clear of the ridge beam it hangs from.
function valleysFollowRoof(r){
  const s=r.project.shell,c=createSupportContext(s).compoundRoof,poly=effectiveFootprint(s),b=r.built,h=b.quantities.timber.hipFraming;
  const ridges=s.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-ridge-'));
  for(const x of h.items.filter(x=>x.role==='valley')){
    const [P,A]=x.planEnds;for(const f of [.1,.3,.5,.7]){const q=[P[0]+(A[0]-P[0])*f,P[1]+(A[1]-P[1])*f],d=[A[0]-P[0],A[1]-P[1]],L=Math.hypot(...d),n=[-d[1]/L,d[0]/L],z=c.heightAt(...q);
      assert.ok(c.heightAt(q[0]+3*n[0],q[1]+3*n[1])>z&&c.heightAt(q[0]-3*n[0],q[1]-3*n[1])>z,x.id+' the roof rises on both sides');assert.ok(inside(poly,q),x.id+' over the house');}
  }
  const parts=b.solids.parts.filter(p=>p.hipRole==='valley');assert.equal(parts.length,h.valleyCount);
  for(const p of parts){assert.ok(validateSolid(p).valid,p.id);assert.equal(p.material,'glulam');
    for(const v of p.vertices){assert.ok(v[2]<=c.heightAt(v[0],v[1])+1e-6,p.id+' stays under the roof');assert.ok(inside(poly,[v[0],v[1]]),p.id+' stays over the house');
      for(const a of ridges){const along=a.axis==='length'?v[0]:v[1],across=a.axis==='length'?v[1]:v[0];if(along>a.start+1&&along<a.end-1)assert.ok(Math.abs(across-a.position)>=a.beam.width/2-1e-6,p.id+' stops at the side of '+a.id);}}}
  return h;
}

test('a gable L frames both valleys from the outside walls up to the side of the wing’s ridge beam',()=>{
  const r=solved(gableL()),h=valleysFollowRoof(r),t=r.built.quantities.timber;
  assert.deepEqual([h.roof,h.hipCount,h.valleyCount,h.ridgeCount,h.postCount],['valleys',0,2,0,0]);
  const vs=h.items.filter(x=>x.role==='valley');
  assert.ok(vs.every(x=>x.rests==='outside_wall'&&x.restsTop==='ridge_beam'),'low end on the outside wall, high end on the ridge beam');
  assert.ok(vs.some(x=>x.planEnds.some(p=>Math.hypot(p[0]-345.6,p[1]-201.6)<1e-6)),'one valley starts at the inside corner');
  assert.ok(vs.every(x=>x.planEnds.some(p=>Math.hypot(p[0]-244.8,p[1]-100.8)<1e-3)),'both valleys meet on the wing ridge');
  assert.ok(vs.every(x=>x.sizeStatus==='placeholder'&&x.widthIn===HIP_PLACEHOLDER_IN.widthIn&&x.depthIn===HIP_PLACEHOLDER_IN.depthIn),'a stated placeholder section');
  // It reaches the ridge beam: the valley's end touches the beam's side (within 1/100″) and its top is below the ridge.
  const wing=r.project.shell.supportLayout.assemblies.find(a=>a.id.startsWith('auto-ridge-wing-')),c=createSupportContext(r.project.shell).compoundRoof;
  for(const p of r.built.solids.parts.filter(p=>p.hipRole==='valley')){near(Math.min(...p.vertices.map(v=>Math.abs(v[1]-wing.position))),wing.beam.width/2,.01,p.id+' touches the ridge beam');assert.ok(Math.max(...p.vertices.map(v=>v[2]))<c.heightAt(244.8,100.8),'below the ridge');}
  // Takeoff: the valleys are glulam beams counted with the timber, and their volume is in its total.
  assert.ok(t.beamCount>=2+r.project.shell.supportLayout.assemblies.filter(a=>a.kind==='beam_columns').length);assert.ok(t.volumeIn3>h.volumeIn3&&h.volumeIn3>0);
  near(h.valleyLengthIn,vs.reduce((n,x)=>n+x.lengthIn,0),1e-9);
  assert.ok(h.needsDesign.some(x=>/point loads/.test(x)),'the ridge beam they land on needs its size designed');
  assert.deepEqual(solved(gableL()).built.quantities.timber.hipFraming,h,'deterministic');
});

test('a gable T and a stepped gable house frame every valley; each hangs from a ridge beam',()=>{
  for(const [name,s,count] of [['T',gableT(),2],['stepped',{...footprintPreset({...structuredClone(defaults),length:480,width:360},'stepped'),roof:'gable',pitch:6},4]]){
    const h=valleysFollowRoof(solved(s));assert.equal(h.valleyCount,count,name);assert.equal(h.hipCount+h.ridgeCount,0,name);
    assert.ok(h.items.filter(x=>x.role==='valley').every(x=>x.rests==='outside_wall'&&x.restsTop==='ridge_beam'),name+' valleys from the outside wall to a ridge beam');
  }
});

test('without a ridge beam to hang from, the valleys meet on a post (placeholder), said in words',()=>{
  // Before the app places its ridge beams (a bare project), the valleys still meet somewhere: a post holds that point.
  const h=run(createBuilderProject(gableL())).quantities.timber.hipFraming;
  assert.equal(h.valleyCount,2);assert.equal(h.postCount,1);assert.ok(h.items.filter(x=>x.role==='valley').every(x=>x.restsTop==='post'));
  assert.ok(h.stillNeedsEngineer.some(x=>/post/.test(x)));
});

test('the decisions say the valleys are framed, with placeholder sizes, and the roof-wings note no longer says they need framing',()=>{
  const r=solved(gableL()),d=r.decisions.find(x=>x.title==='Valley framing'),w=r.decisions.find(x=>x.title==='Roof wings');
  assert.ok(d,'a Valley framing decision');assert.equal(d.value,'2 valley beams');
  assert.match(d.note,/ridge beam it hangs from/);assert.match(d.note,/placeholders: size needs design/);assert.match(d.note,/engineer/i);assert.doesNotMatch(d.value+d.note,/undefined|NaN|hip-framing|null/);
  assert.match(w.note,/A beam runs under each valley/);assert.doesNotMatch(w.note,/not modelled|not framed/);
  assert.ok(!r.decisions.some(x=>x.title==='Hip roof framing'),'no hip roof to describe');
});

test('a valley against a flat wing roof stays unframed and the note says so',()=>{
  const s=gableL(),wing=roofWingLayout(s).segments[1].id,flat={...s,roofWings:{[wing]:{roof:'flat',pitch:0,eaveOverhang:12,rakeOverhang:12}}};
  const c=createSupportContext(flat).compoundRoof,valleys=compoundRoofLines(c).filter(l=>l.kind==='valley');
  const h=run(createBuilderProject(flat)).quantities.timber.hipFraming;
  assert.equal(h?.valleyCount??0,valleys.filter(l=>l.planes.every(p=>Math.hypot(p.a,p.b)>1e-9)).length);
  if(valleys.some(l=>l.planes.some(p=>Math.hypot(p.a,p.b)<=1e-9)))assert.match(wingDecisions(createBuilderProject(flat))[0].note,/meets a flat one/);
});
