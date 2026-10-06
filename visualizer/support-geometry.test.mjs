import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptySupportLayout,cloneSupportLayout,validateSupportLayout,createSupportGeometry} from './support-geometry.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {createSupportContext} from './support-context.mjs';
import {createOccupiedPlanDomains} from './recess.mjs';

const EPS=1e-6,t=4.125,ft=6.875;
const near=(a,b)=>assert.ok(Math.abs(a-b)<EPS,`${a} != ${b}`);
function fixture(patch={}) {
  return {length:360,width:216,wallPly:'TL300S',floorPly:'TL500S',roofPly:'TL500S',floorAxis:'width',ridge:'length',roof:'gable',pitch:6,eaveOverhang:12,rakeOverhang:12,
    storyHeights:[96,108,120],recess:{front:null,back:null},supportLayout:cloneSupportLayout(emptySupportLayout),...patch};
}
function wall(state,patch={}) {
  const axis=state.floorAxis==='width'?'length':'width',cross=axis==='length'?state.length:state.width;
  return {id:'wall-2',supportedFloor:2,kind:'bearing_wall',axis,position:(axis==='length'?state.width:state.length)/2,
    start:t,end:cross-t,layup:'TL300S',...patch};
}
function beam(state,patch={}) {
  const w=wall(state),axis=w.axis;
  return {id:'beam-2',supportedFloor:2,kind:'beam_columns',axis,position:w.position,start:w.start,end:w.end,
    beam:{material:'glulam',width:6,depth:12},columns:[
      {id:'post-a',at:w.start+3,material:'generic_timber',width:6,depth:6},
      {id:'post-b',at:w.end-3,material:'glulam',width:6,depth:6},
    ],...patch};
}
function zone(patch={}) {return {id:'open',story:1,x:150,y:80,width:60,depth:60,minHeadroomIn:null,...patch};}
function support(state,...assemblies) {state.supportLayout.assemblies=assemblies;return state;}
function bounds(part) {return [0,1,2].map(axis=>[Math.min(...part.vertices.map(p=>p[axis])),Math.max(...part.vertices.map(p=>p[axis]))]);}
function assertDisjoint(parts) {
  for(let i=0;i<parts.length;i++)for(let j=i+1;j<parts.length;j++) {
    const a=bounds(parts[i]),b=bounds(parts[j]);
    assert.ok(a.some(([lo,hi],axis)=>Math.min(hi,b[axis][1])-Math.max(lo,b[axis][0])<=EPS),
      `${parts[i].id}/${parts[j].id} have positive-volume overlap`);
  }
}
function solids(geometry,includeRoof=false) {
  const pieces=[...geometry.wallDomains,...geometry.floorDomains,...(includeRoof?geometry.roofDomains:[])].map((d,i)=>({...d,id:`clt-${i}`,operations:[]}));
  return buildSolids({pieces,seams:[],supports:{members:geometry.members}});
}

test('empty supports are an exact geometry no-op across roof kinds, orientations and story counts',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const count of [1,2,4]) {
    const state=fixture({roof,ridge,storyHeights:Array(count).fill(108)}),g=createSupportGeometry(state);
    assert.equal(g.active,false);
    for(const key of ['wallDomains','members','bearingLines','floorDomains','bays','endSeams','review','keepOpenZones','conflicts'])assert.deepEqual(g[key],[]);
    assert.equal(g.structuralApproval,false);assert.equal(g.loadPath.loadChainComplete,false);
  }
});

function independentRoofHeight(s,x,y) {
  const u=s.ridge==='length'?x:y,v=s.ridge==='length'?y:x,U=s.ridge==='length'?s.length:s.width,V=s.ridge==='length'?s.width:s.length,
    eave=s.storyHeights.reduce((a,b)=>a+b,0)+(s.storyHeights.length-1)*ft,k=s.pitch/12;
  return eave+(s.roof==='flat'?0:s.roof==='shed'?k*v:s.roof==='gable'?k*Math.min(v,V-v):k*Math.min(u,U-u,v,V-v));
}
function planArea(polygon) {return Math.abs(polygon.reduce((n,p,i)=>n+p[0]*polygon[(i+1)%polygon.length][1]-p[1]*polygon[(i+1)%polygon.length][0],0))/2;}
function inOccupied(s,x,y) {
  if(x<t-EPS||x>s.length-t+EPS||y<t-EPS||y>s.width-t+EPS)return false;
  const u=s.ridge==='length'?x:y,v=s.ridge==='length'?y:x,U=s.ridge==='length'?s.length:s.width,V=s.ridge==='length'?s.width:s.length;
  for(const end of ['front','back']) {
    const r=s.recess[end];if(!r)continue;const start=r.segment?.start??0,finish=r.segment?start+r.segment.width:V;
    if(v>start+EPS&&v<finish-EPS&&(end==='front'?u<r.depth+t-EPS:u>U-r.depth-t+EPS))return false;
  }return true;
}

test('recess support lines shorten only the actual completely covered connected region and never restore void floor area',()=>{
  const state=fixture({floorAxis:'length',recess:{front:{depth:40,segment:{start:60,width:96},balconyFloor:2,accessRequired:true},back:null}}),
    a=wall(state,{axis:'width',position:20,start:t,end:60});support(state,a);
  const before=JSON.stringify(state),g=createSupportGeometry(state),base=createSupportContext(state),selected=g.floorDomains.filter(d=>d.storyIndex===0);
  assert.equal(base.floorDomains.filter(d=>d.storyIndex===0).length,3);assert.equal(selected.length,4);
  near(selected.reduce((n,d)=>n+planArea(d.polygon),0),(360-2*t)*(216-2*t)-40*96);
  for(const d of selected) {
    const b={x0:Math.min(...d.polygon.map(p=>p[0])),x1:Math.max(...d.polygon.map(p=>p[0])),y0:Math.min(...d.polygon.map(p=>p[1])),y1:Math.max(...d.polygon.map(p=>p[1]))};
    for(const x of [.17,.51,.83])for(const y of [.17,.51,.83])assert.ok(inOccupied(state,b.x0+(b.x1-b.x0)*x,b.y0+(b.y1-b.y0)*y));
    assert.equal(d.strongAxis,'length');
  }
  assert.equal(g.endSeams.filter(s=>s.targetKind==='floor'&&s.supportedFloor===2).length,1);
  assert.equal(base.recessGeometry.balconyDomains.length,1);assert.equal(JSON.stringify(state),before);
  a.end=50;const partial=createSupportGeometry(state);
  assert.equal(partial.floorDomains.filter(d=>d.storyIndex===0).length,3);assert.equal(partial.endSeams.filter(s=>s.targetKind==='floor').length,0);
  a.end=156;assert.throws(()=>createSupportGeometry(state),/actual occupied interior/);
});

test('one-story and top-story occupied unions retain partial/whole/both recess boundaries for every roof and axis',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const partial of [false,true]) {
    const cross=ridge==='length'?216:360,recess={front:{depth:36,segment:partial?{start:cross/3,width:cross/3}:null,balconyFloor:null,accessRequired:true},
      back:{depth:48,segment:partial?{start:cross/3,width:cross/3}:null,balconyFloor:null,accessRequired:true}},
      state=fixture({roof,pitch:roof==='flat'?0:6,ridge,storyHeights:[108],recess}),domains=createOccupiedPlanDomains(state,{wallThickness:t});
    const expected=(state.length-2*t)*(state.width-2*t)-(36+48)*(partial?cross/3:cross-2*t);
    near(domains.reduce((n,d)=>n+(d.x1-d.x0)*(d.y1-d.y0),0),expected);
    for(const d of domains)for(const p of [.13,.47,.79])assert.ok(inOccupied(state,d.x0+(d.x1-d.x0)*p,d.y0+(d.y1-d.y0)*p));
    const c=createSupportContext(state);assert.equal(c.floorDomains.length,0);assert.equal(c.occupiedDomains.length,domains.length);
    assert.equal(c.recessGeometry.balconyDomains.length,0);
  }
});

test('roof walls and profiled beam/posts meet independent min-plane heights and yield exact closed quantities across all roofs',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const stories of [[108],[96,108]])for(const kind of ['bearing_wall','beam_columns']) {
    const state=fixture({roof,pitch:roof==='flat'?0:6,ridge,storyHeights:stories}),a=kind==='bearing_wall'?
      wall(state,{id:'roof-wall',supportedFloor:'roof',axis:'length',position:72,start:t,end:state.length-t}):
      beam(state,{id:'roof-beam',supportedFloor:'roof',axis:'length',position:72,start:t,end:state.length-t,
        columns:[{id:'roof-a',at:12,material:'glulam',width:6,depth:6},{id:'roof-b',at:348,material:'generic_timber',width:6,depth:6}]});
    support(state,a);const g=createSupportGeometry(state),s=solids(g,true),base=stories.length===1?0:96+ft;
    for(const part of s.parts)assert.equal(validateSolid(part).valid,true);
    for(const m of [...g.wallDomains,...g.members]) {
      assert.equal(m.supportedFloor,'roof');assert.equal(m.ownerStoryIndex,stories.length-1);assert.equal(m.targetKind,'roof');
      const part=s.parts.find(p=>p.id===(m.kind==='bearing_wall'?`clt-${g.wallDomains.indexOf(m)}`:m.id));
      near(part.volumeIn3,m.volumeIn3);assert.ok(m.volumeIn3>0);
      if(m.kind==='beam') {
        for(const p of m.polygon)near(p[2],independentRoofHeight(state,p[0],p[1]));
        assert.equal(m.sectionDepthInterpretation,'vertical_concept_depth');near(m.sectionDepthIn,12);
        near(m.projectedLengthIn,m.segmentProjectedLengthIn);near(m.profileLengthIn,m.segmentProfileLengthIn);
      } else {
        const topFaces=part.faces.map(f=>f.map(i=>part.vertices[i])).filter(f=>{
          let nz=0;for(let i=1;i<f.length-1;i++)nz+=(f[i][0]-f[0][0])*(f[i+1][1]-f[0][1])-(f[i][1]-f[0][1])*(f[i+1][0]-f[0][0]);
          return nz>EPS;
        });assert.ok(topFaces.length);
        for(const face of topFaces)for(const p of face)near(p[2],independentRoofHeight(state,p[0],p[1])-(m.kind==='column'?12:0));
        near(topFaces.reduce((n,f)=>n+planArea(f),0),m.footprint.width*m.footprint.depth);
      }
    }
    const projected=g.roofDomains.reduce((n,d)=>n+planArea(d.polygon),0);
    near(projected,(state.length+2*(ridge==='length'?state.rakeOverhang:state.eaveOverhang))*(state.width+2*(ridge==='length'?state.eaveOverhang:state.rakeOverhang)));
    assert.equal(g.loadPath.loadChainComplete,false);assert.equal(g.structuralStatus,'NOT_EVALUATED');
  }
});

test('a roof beam that stops short of the end walls keeps the rake strips continuous',()=>{
  const state=fixture({storyHeights:[108]});
  support(state,beam(state,{id:'short',supportedFloor:'roof',axis:'length',position:60,start:60,end:300,columns:[{id:'short-a',at:66,material:'glulam',width:6,depth:6},{id:'short-b',at:294,material:'glulam',width:6,depth:6}]}));
  const low=createSupportGeometry(state).bays.filter(b=>b.faceId==='roof-low');
  assert.equal(low.filter(b=>b.unsupportedStrip).length,2);
});
test('wall-to-wall roof beams also split the strips over the end walls and rakes; known clear spans are distinguished from unknown edges',()=>{
  const state=fixture({storyHeights:[108]}),make=(id,position)=>beam(state,{id,supportedFloor:'roof',axis:'length',position,
    columns:[{id:`${id}-a`,at:12,material:'glulam',width:6,depth:6},{id:`${id}-b`,at:348,material:'glulam',width:6,depth:6}]});
  support(state,make('line-a',60),make('line-b',84));const g=createSupportGeometry(state),low=g.bays.filter(b=>b.faceId==='roof-low');
  assert.equal(low.filter(b=>b.fullySupported).length,1);
  const known=low.find(b=>b.fullySupported);near(known.projectedClearSpanIn,18);near(known.slopeClearSpanIn,18*Math.sqrt(1+.5*.5));
  for(const b of low.filter(b=>b.missingBearing)) {
    assert.equal(b.panelClearSpanIn,null);assert.equal(b.projectedClearSpanIn,null);assert.ok(b.panelSurfaceLengthIn>0);
  }
  assert.equal(low.filter(b=>b.unsupportedStrip).length,0,'no strip keeps its full eave-to-ridge length');
  assert.equal(g.endSeams.filter(s=>s.application==='roof').length,2);assert.equal(g.partitionConnections.filter(c=>c.application==='roof').length,0,'no artificial lateral strip seams');
  for(const seam of g.endSeams.filter(s=>s.application==='roof'))for(const p of seam.bearingPoints)near(p[2],independentRoofHeight(state,p[0],p[1]));
  const base=createSupportContext(state),high=g.roofDomains.filter(d=>d.regionId==='roof-high');
  assert.deepEqual(high,[base.roofDomains.find(d=>d.regionId==='roof-high')]);
  for(const d of g.roofDomains)assert.deepEqual(d.lengthAxis,base.roofDomains.find(b=>b.regionId===(d.baseDomainId??d.regionId)).lengthAxis);
});

test('profiled hip beam segments with overlapping bounding boxes have zero actual overlap and stable segment quantities',()=>{
  const state=fixture({roof:'hip',storyHeights:[108]}),a=beam(state,{id:'hip-beam',supportedFloor:'roof',axis:'length',position:108});support(state,a);
  const g=createSupportGeometry(state),pieces=g.members.filter(m=>m.kind==='beam');assert.equal(pieces.length,4);
  assert.ok(pieces.some((p,i)=>pieces.slice(i+1).some(q=>[0,1,2].every(axis=>{
    const key=['x','y','z'][axis];return Math.min(p.bounds[`${key}1`],q.bounds[`${key}1`])-Math.max(p.bounds[`${key}0`],q.bounds[`${key}0`])>EPS;
  }))));
  const s=solids(g);for(const p of s.parts)assert.equal(validateSolid(p).valid,true);
  for(const p of pieces) {assert.ok(p.assemblyProjectedLengthIn>p.segmentProjectedLengthIn);near(p.volumeIn3,planArea(p.polygon)*12);}
  const reversed={...state,supportLayout:cloneSupportLayout(state.supportLayout)};reversed.supportLayout.assemblies[0].columns.reverse();
  assert.deepEqual(createSupportGeometry(reversed),g);
});

test('roof post chains trace lower slab supports and preserve transfer flags; raked beam headroom uses the whole zone',()=>{
  const state=fixture({storyHeights:[96,108]}),lower=beam(state),upper=beam(state,{id:'roof',supportedFloor:'roof',columns:
    lower.columns.map(c=>({...c,id:`roof-${c.id}`}))});support(state,lower,upper);
  let g=createSupportGeometry(state),path=g.loadPath.assemblies.find(a=>a.supportedFloor==='roof');assert.equal(path.verticalAlignment,'aligned');assert.equal(path.loadChainComplete,false);
  upper.columns[0].at+=40;g=createSupportGeometry(state);path=g.loadPath.assemblies.find(a=>a.supportedFloor==='roof');
  assert.ok(path.flags.includes('beam_transfer_unresolved'));assert.equal(path.transferRequired,true);
  const single=fixture({storyHeights:[96]}),raked=beam(single,{id:'raked',supportedFloor:'roof',axis:'width',position:180,start:t,end:216-t,
    columns:[{id:'raked-a',at:20,material:'glulam',width:6,depth:6},{id:'raked-b',at:196,material:'glulam',width:6,depth:6}]});
  support(single,raked);single.supportLayout.keepOpenZones=[zone({story:1,x:179,y:40,width:2,depth:20,minHeadroomIn:107})];
  g=createSupportGeometry(single);const conflict=g.conflicts.find(c=>c.assemblyId==='raked');assert.equal(conflict.type,'headroom');near(conflict.availableHeadroomIn,104);
  assert.ok(g.loadPath.assemblies[0].flags.includes('roof_profile_transition_unresolved'));
  single.supportLayout.keepOpenZones[0].minHeadroomIn=104;assert.deepEqual(createSupportGeometry(single).conflicts,[]);
});

test('strict layout rejects missing/unknown/null fields, sparse arrays and duplicate stable IDs',()=>{
  const state=fixture(),valid=support(state,beam(state)).supportLayout;
  const invalid=[];
  invalid.push(null,{}, {...valid,other:true},{...valid,loads:{...valid.loads,capacity:100}});
  invalid.push({...valid,assemblies:[{...valid.assemblies[0],beam:{...valid.assemblies[0].beam,strength:2000}}]});
  invalid.push({...valid,assemblies:[{...valid.assemblies[0],columns:[{...valid.assemblies[0].columns[0],at:Infinity}]}]});
  invalid.push({...valid,manualTargetBayIn:NaN},{...valid,loads:{livePsf:-1,superimposedDeadPsf:null}});
  const sparse=[];sparse.length=1;invalid.push({...valid,assemblies:sparse});
  const extra=[];extra.other=true;invalid.push({...valid,assemblies:extra});
  invalid.push({...valid,keepOpenZones:[zone({id:'post-a'})]});
  invalid.push({...valid,assemblies:[{...valid.assemblies[0],columns:[{...valid.assemblies[0].columns[0],material:'steel'}]}]});
  invalid.push({...valid,assemblies:[{...wall(state),layup:'custom'}]});
  invalid.push({...valid,assemblies:[{...wall(state),id:'W001'}]});
  for(const layout of invalid)assert.throws(()=>validateSupportLayout(layout,state));
  assert.equal(validateSupportLayout({...valid,loads:{livePsf:0,superimposedDeadPsf:12.5,snowPsf:null}},state).loads.livePsf,0);
});

test('clone owns all nested support records and geometry leaves caller state unchanged',()=>{
  const state=fixture();support(state,beam(state),wall(state,{id:'wall-3',supportedFloor:3}));
  state.supportLayout.keepOpenZones=[zone()];const before=JSON.stringify(state);
  const clone=cloneSupportLayout(state.supportLayout);
  clone.assemblies[0].beam.depth=18;clone.assemblies[0].columns[0].width=8;clone.assemblies[1].layup='TL700S';
  clone.keepOpenZones[0].x=10;clone.loads.livePsf=40;clone.assemblies.push(wall(state,{id:'extra'}));
  assert.equal(JSON.stringify(state),before);
  createSupportGeometry(state);assert.equal(JSON.stringify(state),before);
});

test('assemblies use occupied recess domains, reject voids and unsupported stories, and zones leave surfaces intact',()=>{
  const state=fixture();state.recess.front={depth:36,segment:null,balconyFloor:null,accessRequired:true};
  support(state,wall(state));assert.throws(()=>createSupportGeometry(state),/actual occupied interior/);
  state.supportLayout.assemblies[0].start=36+t;assert.doesNotThrow(()=>createSupportGeometry(state));
  state.supportLayout.assemblies=[];state.supportLayout.keepOpenZones=[zone()];
  assert.equal(createSupportGeometry(state).active,false);
  const flat=fixture({storyHeights:[96]});support(flat,wall(flat));assert.throws(()=>createSupportGeometry(flat),/existing upper floor/);
  const upper=fixture();support(upper,wall(upper,{supportedFloor:4}));assert.throws(()=>createSupportGeometry(upper),/existing upper floor/);
});

test('full transverse walls split panel stock intervals at centerlines and clear spans at bearing faces on both world axes',()=>{
  for(const floorAxis of ['length','width'])for(const ridge of ['length','width']) {
    const state=fixture({floorAxis,ridge}),a=wall(state,{layup:'TL700S'});support(state,a);
    const g=createSupportGeometry(state),bays=g.bays.filter(b=>b.supportedFloor===2),size=floorAxis==='length'?state.length:state.width;
    assert.equal(g.bearingLines[0].eligibleForPanelBays,true);assert.equal(bays.length,2);assert.equal(g.endSeams.length,1);
    for(const b of bays) {near(b.panelCutLengthIn,size/2-t);near(b.requiredPanelLengthIn,b.panelCutLengthIn);
      near(b.panelClearSpanIn,size/2-t-9.625/2);assert.ok(b.panelCutLengthIn>b.panelClearSpanIn);
      assert.equal(b.stockLengthMeaning,'required_panel_cut_length_compatibility_alias');}
    near(g.wallDomains[0].thickness,9.625);
    assert.equal(g.wallDomains[0].application,'bearing_wall');assert.equal(g.wallDomains[0].strongAxis,'vertical');
    const slabArea=g.floorDomains.filter(d=>d.supportedFloor===2).reduce((n,d)=>(n+(d.localBounds.x1-d.localBounds.x0)*(d.localBounds.y1-d.localBounds.y0)),0);
    near(slabArea,(state.length-2*t)*(state.width-2*t));
    assert.equal(g.bays.filter(b=>b.supportedFloor===3).length,1);
    const seam=g.endSeams[0];near(seam.points[0][2],96+ft);near(seam.bearingPoints[0][2],96);
    near(seam.points[0][floorAxis==='length'?0:1],a.position);
    assert.equal(seam.jointId,'butt');assert.equal(seam.operationIds.length,0);assert.equal(seam.structuralApproval,false);
  }
});

test('partial/parallel supports and column points do not partition global one-way floor bays',()=>{
  const state=fixture();
  for(const a of [wall(state,{end:200}),wall(state,{axis:'width',position:180,end:state.width-t}),
    beam(state,{start:100,end:200,columns:[{id:'single',at:150,material:'glulam',width:6,depth:6}]})]) {
    support(state,a);const g=createSupportGeometry(state);
    assert.equal(g.bays.filter(b=>b.supportedFloor===2).length,1);assert.equal(g.endSeams.length,0);
    assert.ok(g.bearingLines.every(b=>!b.eligibleForPanelBays));
    near(g.bays[0].panelClearSpanIn,state.width-2*t);
  }
  support(state,beam(state,{columns:[]}));const floating=createSupportGeometry(state);
  assert.equal(floating.bearingLines.length,1);assert.equal(floating.members.length,1);
  assert.equal(floating.loadPath.assemblies[0].verticalAlignment,'floating_transfer');
  assert.ok(floating.loadPath.assemblies[0].flags.includes('beam_support_unresolved'));
});

test('closed beams/posts/walls/slabs touch without positive volume and belong to the occupied story below their floor',()=>{
  for(const floorAxis of ['length','width']) {
    const state=fixture({floorAxis}),a=beam(state),upper=wall(state,{id:'wall-upper',supportedFloor:3});support(state,a,upper);
    const g=createSupportGeometry(state),s=solids(g);
    for(const part of s.parts)assert.equal(validateSolid(part).valid,true);
    assertDisjoint(s.parts);
    const timber=g.members,beamPart=timber.find(p=>p.kind==='beam'),posts=timber.filter(p=>p.kind==='column');
    near(beamPart.bounds.z1,96);near(beamPart.bounds.z0,84);
    for(const post of posts) {near(post.bounds.z0,0);near(post.bounds.z1,84);assert.equal(post.storyIndex,0);assert.equal(post.supportedFloor,2);}
    near(beamPart.grossVolumeIn3,(a.end-a.start)*6*12);near(posts[0].grossVolumeIn3,6*6*84);
    near(g.wallDomains[0].bounds.z0,96+ft);near(g.wallDomains[0].bounds.z1,96+ft+108);
    assert.equal(g.wallDomains[0].storyIndex,1);assert.equal(g.wallDomains[0].supportedFloor,3);
    assert.equal(s.totals.glulamVolumeIn3+s.totals.genericTimberVolumeIn3,s.totals.supportMemberVolumeIn3);
  }
});

test('beam clear spans use world-axis column faces and remain distinct from panel clear spans',()=>{
  for(const floorAxis of ['length','width']) {
    const state=fixture({floorAxis}),a=beam(state);
    a.columns=[{id:'left',at:50,material:'glulam',width:8,depth:14},{id:'right',at:150,material:'generic_timber',width:10,depth:18}];
    support(state,a);const g=createSupportGeometry(state),m=g.members[0],width=a.axis==='length'?[8,10]:[14,18];
    near(m.beamClearSpansIn[0],100-(width[0]+width[1])/2);near(m.beamSpans[0].centerlineSpanIn,100);
    assert.notEqual(m.beamClearSpansIn[0],g.bays[0].panelClearSpanIn);
    assert.equal(g.members.find(m=>m.columnId==='left').sectionDepthIn,14);
    assert.ok(g.loadPath.assemblies[0].flags.includes('beam_end_transfer_unresolved'));
  }
});

test('keep-open zones retain wall/post conflicts and permit overhead beams only at chosen headroom',()=>{
  const state=fixture();support(state,beam(state));state.supportLayout.keepOpenZones=[zone()];
  let g=createSupportGeometry(state);assert.deepEqual(g.conflicts,[]);assert.equal(g.keepOpenZones.length,1);
  state.supportLayout.keepOpenZones[0].minHeadroomIn=84;assert.deepEqual(createSupportGeometry(state).conflicts,[]);
  state.supportLayout.keepOpenZones[0].minHeadroomIn=85;g=createSupportGeometry(state);
  assert.equal(g.conflicts.length,1);assert.equal(g.conflicts[0].type,'headroom');near(g.conflicts[0].availableHeadroomIn,84);
  support(state,wall(state));state.supportLayout.keepOpenZones=[zone()];g=createSupportGeometry(state);
  assert.equal(g.conflicts[0].type,'keep_open_obstruction');assert.equal(g.wallDomains.length,1);
  const a=beam(state);support(state,a);state.supportLayout.keepOpenZones=[zone({x:a.columns[0].at-1,y:107,width:2,depth:2})];
  g=createSupportGeometry(state);assert.ok(g.conflicts.some(c=>c.memberId==='support-column-post-a'));
  state.supportLayout.keepOpenZones=[zone({story:2,minHeadroomIn:200})];g=createSupportGeometry(state);
  assert.equal(g.conflicts.length,1);assert.equal(g.conflicts[0].assemblyId,null);near(g.conflicts[0].availableHeadroomIn,108);
});

test('touching zone and support footprint edges do not conflict and wrong-story zones do not obstruct',()=>{
  const state=fixture();support(state,wall(state));
  state.supportLayout.keepOpenZones=[zone({y:108+t/2,depth:20}),zone({id:'other-floor',story:2})];
  assert.deepEqual(createSupportGeometry(state).conflicts,[]);
  state.supportLayout.keepOpenZones[0].y-=.01;
  assert.equal(createSupportGeometry(state).conflicts.length,1);
});

test('aligned patterns, floating patterns and partial lower contacts retain unresolved load paths',()=>{
  const state=fixture(),lower=wall(state),upper=wall(state,{id:'wall-3',supportedFloor:3});support(state,lower,upper);
  let g=createSupportGeometry(state);assert.equal(g.loadPath.assemblies[0].verticalAlignment,'foundation_unsized');
  assert.equal(g.loadPath.assemblies[1].verticalAlignment,'aligned');assert.equal(g.loadPath.assemblies[1].loadChainComplete,false);
  upper.position+=30;g=createSupportGeometry(state);assert.equal(g.loadPath.assemblies[1].verticalAlignment,'floating_transfer');
  upper.position=lower.position;lower.end-=40;g=createSupportGeometry(state);assert.equal(g.loadPath.assemblies[1].verticalAlignment,'partial');
  for(const record of g.loadPath.assemblies) {
    assert.equal(record.structuralStatus,'NOT_EVALUATED');assert.equal(record.structuralApproval,false);
    assert.ok(record.flags.includes('bearing_unresolved'));assert.ok(record.flags.includes('source_applicability_unresolved'));
  }
  assert.equal(g.loadPath.foundationStatus,'unsized');assert.equal(g.loadPath.transferStatus,'unresolved');
});

test('physical member intersections and exterior wall overlap are rejected without automatic notches',()=>{
  const state=fixture();support(state,wall(state),wall(state,{id:'cross',axis:'width',position:180,start:t,end:216-t}));
  assert.throws(()=>createSupportGeometry(state),/overlap in positive volume/);
  support(state,wall(state,{position:t}));assert.throws(()=>createSupportGeometry(state),/actual occupied interior/);
  const a=beam(state);a.columns[1].at=a.columns[0].at+1;support(state,a);
  assert.throws(()=>createSupportGeometry(state),/overlap in positive volume/);
  a.columns[1].at=a.columns[0].at+6;assert.doesNotThrow(()=>createSupportGeometry(state));
  a.beam.depth=96;assert.throws(()=>createSupportGeometry(state),/positive occupied-story clearance/);
});

test('an upper post over a lower beam needs a same-position lower post, and walls over beams retain transfer flags',()=>{
  const state=fixture(),lower=beam(state),upper=beam(state,{id:'beam-upper',supportedFloor:3,
    columns:[{id:'upper-a',at:lower.columns[0].at,material:'glulam',width:6,depth:6},
      {id:'upper-b',at:lower.columns[1].at,material:'glulam',width:6,depth:6}]});
  support(state,lower,upper);let g=createSupportGeometry(state),path=g.loadPath.assemblies[1];
  assert.equal(path.verticalAlignment,'aligned');assert.equal(path.transferRequired,false);
  assert.ok(path.contacts.every(c=>c.status==='aligned_conceptual_contact'));
  assert.equal(path.loadChainComplete,false);
  upper.columns[0].at+=40;g=createSupportGeometry(state);path=g.loadPath.assemblies[1];
  assert.equal(path.verticalAlignment,'partial');assert.equal(path.transferRequired,true);
  assert.ok(path.flags.includes('transfer_required_not_designed'));assert.ok(path.flags.includes('beam_transfer_unresolved'));
  assert.equal(path.contacts.find(c=>c.memberId==='support-column-upper-a').status,'beam_transfer_unresolved');
  assert.ok(g.review.some(s=>s.includes('without a same-position lower post')));
  support(state,lower,wall(state,{id:'wall-upper',supportedFloor:3}));g=createSupportGeometry(state);path=g.loadPath.assemblies[1];
  assert.equal(path.transferRequired,true);assert.ok(path.flags.includes('wall_to_beam_transfer_unresolved'));
  assert.equal(path.contacts[0].status,'wall_to_beam_transfer_unresolved');
  assert.equal(path.structuralStatus,'NOT_EVALUATED');assert.equal(path.structuralApproval,false);
});

test('geometry is deterministic under support/column/zone insertion order and rejects inconsistent supplied datums',()=>{
  const state=fixture(),a=beam(state,{position:65}),b=beam(state,{id:'beam-other',position:150,
    columns:[{id:'other-a',at:20,material:'glulam',width:6,depth:6},{id:'other-b',at:340,material:'glulam',width:6,depth:6}]});
  support(state,a,b);state.supportLayout.keepOpenZones=[zone({id:'zone-b',x:4,y:30,width:40,depth:140}),zone({id:'zone-a'})];
  const g=createSupportGeometry(state),reversed={...state,supportLayout:cloneSupportLayout(state.supportLayout)};
  reversed.supportLayout.assemblies.reverse();reversed.supportLayout.assemblies.forEach(a=>a.columns.reverse());reversed.supportLayout.keepOpenZones.reverse();
  assert.deepEqual(createSupportGeometry(reversed),g);
  assert.deepEqual(createSupportGeometry(state),g);
  const stories=[{index:0,baseZ:0,clearTopZ:96,floorTopZ:96+ft},{index:1,baseZ:96+ft+1,clearTopZ:204+ft+1,floorTopZ:204+2*ft+1},
    {index:2,baseZ:204+2*ft+1,clearTopZ:324+2*ft+1,floorTopZ:null}];
  assert.throws(()=>createSupportGeometry(state,{stories,wallThickness:t,floorThickness:ft}),/inconsistent occupied-story or slab datums/);
});
