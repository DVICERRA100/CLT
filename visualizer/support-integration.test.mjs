import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {defaults,cloneState,validate,build,saveState,loadState,csv} from './model.mjs';
import {emptySupportLayout,cloneSupportLayout} from './support-geometry.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {materialQuantities} from './materials.mjs';
import {suggestEfficientDimensions} from './efficiency.mjs';
import {createSupportContext} from './support-context.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const t=4.125;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6*Math.max(1,Math.abs(b)),`${a} differs from ${b}`);
const state=(patch={})=>({...cloneState(defaults),storyHeights:[108,108],floorAxis:'length',joint:'butt',...patch});
const layout=(assemblies=[],keepOpenZones=[])=>({...cloneSupportLayout(emptySupportLayout),assemblies,keepOpenZones});
const wall=(patch={})=>({id:'wall-2',supportedFloor:2,kind:'bearing_wall',axis:'width',position:180,start:t,end:216-t,layup:'TL300S',...patch});
const beam=(patch={})=>({id:'beam-2',supportedFloor:2,kind:'beam_columns',axis:'width',position:180,start:t,end:216-t,beam:{material:'glulam',width:6,depth:16},columns:[{id:'post-a',at:12,material:'generic_timber',width:8,depth:8},{id:'post-b',at:204,material:'generic_timber',width:8,depth:8}],...patch});
const complete=s=>{const model=build(s,catalog,rules),solids=buildSolids(model),materials=materialQuantities(model,solids);return {model,solids,materials};};

test('strict support root migrates only a missing legacy field and deeply clones saved/history state',()=>{
  const source=state({supportLayout:layout([beam()],[{id:'open-zone',story:1,x:40,y:40,width:36,depth:36,minHeadroomIn:80}])});
  source.supportLayout.loads.livePsf=40;
  const original=JSON.stringify(source),copy=cloneState(source);
  copy.supportLayout.assemblies[0].beam.depth=20;
  copy.supportLayout.assemblies[0].columns[0].width=10;
  copy.supportLayout.keepOpenZones[0].x=44;
  copy.supportLayout.loads.livePsf=50;
  assert.equal(JSON.stringify(source),original);
  const restored=loadState(saveState(source));assert.deepEqual(restored,source);
  restored.supportLayout.assemblies[0].columns[0].at=18;
  assert.equal(JSON.stringify(source),original);
  const legacy=JSON.parse(saveState(source));delete legacy.state.supportLayout;
  const notes=[],migrated=loadState(JSON.stringify(legacy),{onMigration:n=>notes.push(n)});
  assert.deepEqual(migrated.supportLayout,emptySupportLayout);assert.equal(notes.length,1);assert.match(notes[0],/empty/);
  for(const invalid of [null,{},[],{...layout(),unknown:true}]){
    assert.throws(()=>validate(state({supportLayout:invalid})),/support/i);
    const saved=JSON.parse(saveState(source));saved.state.supportLayout=invalid;
    assert.throws(()=>loadState(JSON.stringify(saved)),/support/i);
  }
  const missing=state();delete missing.supportLayout;assert.throws(()=>validate(missing));
});

test('empty support layout preserves V3 panel geometry, stock, joints and closed solids for every roof/joint',()=>{
  // Captured before support integration. The fingerprints cover the entire
  // panel/solid geometry and stock accounting, including source metadata.
  // Re-captured 2026-10-04 when stock packing began keeping Sterling's 1/4 in panel
  // length tolerance in reserve (model.mjs PANEL_LENGTH_TOLERANCE_IN): stock records changed.
  // Re-captured 2026-10-05 for sloped roofs: every roof face now lays panels from the front (support-context.mjs),
  // so both slopes keep their partial panel at the back. Stock counts and purchased area are unchanged.
  const snapshots={
    'gable:butt':'873d439193532c66bc468ea7d017d55387d167324cbeb4b252ebd7e924f427a8',
    'gable:half_lap':'0ac8d4e294b19c5a17a2824d7dd23c531126a1c0251696bb93cacd84e45fb27a',
    'gable:recessed_spline':'7dac81f037406d640654d9e17e77289af7836d2c8a24da2620c08fff101e00d6',
    'shed:butt':'21c5f863788d0dee818c0a83dcfd5968b4b0a45b47d5680ccc9d9933aba0e0e0',
    'shed:half_lap':'2b07aeadd4d4d566dd65af421f0b1b2b0c793b902b26654f1973bd6d7c3f1cf5',
    'shed:recessed_spline':'6b827c9c66c01929eb536408f48019c8a1a4bdf3ca87718d5af9f08487247bda',
    'flat:butt':'0dba48d56f6fa2a96e20c31bc93fc922b71fc07290da85f97ab301f2475decef',
    'flat:half_lap':'b61909fb6be8366d25bdfae8c2db5ab5f5fb1dd09bd94ed9e2a6c370d5589061',
    'flat:recessed_spline':'f2726de9232d55c44b81e98432651fa2ec5f3e2bc53fdae4032a38cc642db319',
    'hip:butt':'87ad50dbaebbc2c53cecae5b12f5426300b054d66d6075e2f0ad1b977e3aa60d',
    'hip:half_lap':'2768d6ec1283cba08edb56fc4544f93dcf3e2b93f3f2a0ecb1bbdfaa6e27bbf1',
    'hip:recessed_spline':'1ebdce0eef65f2d28a92160ca7f1e3c302a1eb790bc35a3c360dbe3186de4500',
  };
  for(const roof of ['gable','shed','flat','hip'])for(const joint of ['butt','half_lap','recessed_spline']){
    const {model:m,solids:s}=complete(state({roof,joint,pitch:roof==='flat'?0:6,storyHeights:[96,108]}));
    const geometry={pieces:m.pieces,seams:m.seams,regions:m.regions,stocks:m.stocks,bad:m.bad,totals:m.totals,parts:s.parts,outlines:s.outlines};
    assert.equal(createHash('sha256').update(JSON.stringify(geometry)).digest('hex'),snapshots[`${roof}:${joint}`],`${roof}/${joint}`);
    assert.equal(m.supports.active,false);assert.equal(s.totals.supportMemberVolumeIn3,0);
    assert.equal(csv(m).split('\n')[0],'piece_id,application,layup,strong_axis,cut_width_in,cut_length_in,net_coverage_ft2,raw_blank_ft2,stock_id,sku,operations,physical_volume_in3,status,structural_approval');
  }
});

test('full transverse CLT wall creates stock-fit floor bays with bearing butt end seams and separate span roles',()=>{
  const bare=complete(state()),s=state({supportLayout:layout([wall()])}),snapshot=JSON.stringify(s);
  const {model:m,solids,materials:q}=complete(s);
  assert.equal(JSON.stringify(s),snapshot);assert.ok(bare.model.bad.some(id=>bare.model.pieces.find(p=>p.id===id).application==='floor'));
  assert.equal(m.bad.length,0);assert.equal(m.supports.bays.filter(b=>b.targetKind==='floor').length,2);assert.equal(m.supports.endSeams.length,1);
  const floors=m.pieces.filter(p=>p.application==='floor'),walls=m.pieces.filter(p=>p.application==='bearing_wall');
  assert.ok(walls.length);assert.ok(walls.every(p=>p.layup==='TL300S'&&p.strongAxis==='vertical'&&p.storyIndex===0&&p.supportedFloor===2&&p.stockId));
  assert.ok(floors.every(p=>p.cutLength===180-t&&p.panelCutLengthIn===p.cutLength&&p.requiredPanelLengthIn===p.cutLength));
  assert.ok(floors.every(p=>p.panelClearSpanIn<p.panelCutLengthIn));
  assert.ok(floors.every(p=>m.stocks.find(stock=>stock.id===p.stockId).length>p.panelCutLengthIn));
  near(m.supports.bays.find(b=>b.targetKind==='floor').panelClearSpanIn,180-t-t/2);
  const end=m.supports.endSeams[0];assert.equal(end.jointId,'butt');assert.equal(end.splineSpec,null);assert.deepEqual(end.operationIds,[]);
  assert.ok(end.points.every(p=>p[0]===180));assert.ok(end.participants.length>=2);
  assert.ok(end.participants.every(p=>floors.some(f=>f.id===p.pieceId)));
  for(const p of solids.parts)assert.equal(validateSolid(p).valid,true,p.id);
  const wallParts=solids.parts.filter(p=>p.application==='bearing_wall');
  assert.ok(wallParts.every(p=>Math.min(...p.vertices.map(v=>v[2]))===0&&Math.max(...p.vertices.map(v=>v[2]))===108));
  near(q.bearingWallCltVolumeIn3,wallParts.reduce((n,p)=>n+p.volumeIn3,0));
  near(q.demandedCltVolumeIn3,solids.totals.cltVolumeIn3);assert.equal(q.supportMemberVolumeIn3,0);
  assert.equal(m.structuralStatus,'NOT_EVALUATED');assert.equal(m.structuralApproval,false);
});

test('beam and columns create closed concept solids with editable sections, clear-span and gross-volume accounting',()=>{
  const {model:m,solids,materials:q}=complete(state({supportLayout:layout([beam()])}));
  const members=solids.parts.filter(p=>['beam','column'].includes(p.application));
  assert.equal(members.length,3);assert.equal(m.supports.members.length,3);assert.equal(m.pieces.some(p=>p.application==='beam'||p.application==='column'),false);
  const beamPart=members.find(p=>p.application==='beam'),posts=members.filter(p=>p.application==='column');
  near(Math.max(...beamPart.vertices.map(p=>p[2])),108);near(Math.min(...beamPart.vertices.map(p=>p[2])),92);
  assert.ok(posts.every(p=>Math.min(...p.vertices.map(v=>v[2]))===0&&Math.max(...p.vertices.map(v=>v[2]))===92));
  for(const part of members){assert.equal(validateSolid(part).valid,true);assert.equal(part.storyIndex,0);assert.equal(part.supportedFloor,2);assert.equal(part.structuralStatus,'NOT_EVALUATED');}
  near(q.glulamVolumeIn3,(216-2*t)*6*16);near(q.genericTimberVolumeIn3,2*8*8*92);
  near(q.supportMemberVolumeIn3,q.glulamVolumeIn3+q.genericTimberVolumeIn3);near(q.grossMemberVolumeIn3,q.supportMemberVolumeIn3);
  near(q.demandedCltVolumeIn3,solids.parts.filter(p=>p.material==='clt').reduce((n,p)=>n+p.volumeIn3,0));
  assert.equal(q.supportMemberStockCount,null);assert.equal(q.memberQuantities.length,3);
  assert.ok(q.memberQuantities.every(p=>p.stockCount===null&&p.sku===null&&p.structuralStatus==='NOT_EVALUATED'));
  assert.equal(q.memberQuantities.find(p=>p.application==='beam').sectionDepthIn,16);
  assert.ok(m.supports.members.find(p=>p.application==='beam').beamClearSpansIn.every(span=>span<192));
  const rows=csv(m).split('\n'),header=rows[0].split(',');
  assert.equal(rows.length,m.pieces.length+members.length+1);assert.ok(header.includes('gross_member_volume_in3'));
  assert.ok(header.includes('panel_cut_length_in'));assert.equal(header.includes('panel_stock_length_in'),false);
  const timberRow=rows.find(row=>row.startsWith(`${beamPart.id},`)).split(',');
  assert.equal(timberRow[header.indexOf('material')],'glulam');assert.equal(timberRow[header.indexOf('sku')],'');assert.equal(timberRow[header.indexOf('stock_id')],'');
  assert.equal(timberRow[header.indexOf('section_depth_in')],'16');assert.equal(timberRow[header.indexOf('quantity_scope')],'concept_gross_member_stock_unknown');
});

test('supported bays preserve every roof, lateral joint profile, both floor axes and sourced wall layups',()=>{
  for(const roof of ['gable','shed','flat','hip'])for(const floorAxis of ['length','width'])for(const [joint,layup] of [['butt','TL300S'],['half_lap','TL500S'],['recessed_spline','TL700S']])for(const kind of ['bearing_wall','beam_columns']){
    const patch={roof,floorAxis,joint,pitch:roof==='flat'?0:6},base=build(state(patch),catalog,rules);
    const axis=floorAxis==='length'?'width':'length',position=floorAxis==='length'?180:108,end=floorAxis==='length'?216-t:360-t;
    const assembly=kind==='bearing_wall'?wall({axis,position,end,layup}):beam({axis,position,end,columns:[{id:'post-a',at:12,material:'generic_timber',width:8,depth:8},{id:'post-b',at:end-8,material:'glulam',width:8,depth:8}]});
    const {model:m,solids,materials:q}=complete(state({...patch,supportLayout:layout([assembly])}));
    const originalRoof=new Map(base.regions.filter(r=>r.application==='roof').map(r=>[r.id,r.polygon]));
    for(const region of m.regions.filter(r=>r.application==='roof'))assert.deepEqual(region.polygon,originalRoof.get(region.id));
    assert.ok(solids.parts.every(p=>validateSolid(p).valid));assert.equal(m.supports.endSeams.length,1);
    assert.ok(m.pieces.filter(p=>p.application==='floor').every(p=>p.strongAxis===floorAxis&&p.panelCutLengthIn===p.cutLength));
    if(kind==='bearing_wall')assert.ok(m.pieces.filter(p=>p.application==='bearing_wall').every(p=>p.layup===layup&&p.thickness==={TL300S:4.125,TL500S:6.875,TL700S:9.625}[layup]));
    for(const seam of m.supports.endSeams){assert.equal(seam.jointId,'butt');assert.equal(seam.splineSpec,null);assert.deepEqual(seam.operationIds,[]);}
    near(q.grossBlankVolumeIn3,q.demandedCltVolumeIn3+q.shapeTrimVolumeIn3+q.machiningRemovedVolumeIn3);
    near(q.demandedCltVolumeIn3,solids.totals.cltVolumeIn3);assert.equal(q.price,null);assert.equal(q.structuralStatus,'NOT_EVALUATED');
  }
});

test('partial and parallel supports remain visible without shortening unsupported global floor panel lengths',()=>{
  const original=complete(state());
  for(const assembly of [wall({start:30,end:186}),wall({axis:'length',position:108,start:t,end:360-t}),beam({start:30,end:186,columns:[{id:'p1',at:36,material:'glulam',width:6,depth:6},{id:'p2',at:180,material:'glulam',width:6,depth:6}]})]){
    const {model:m}=complete(state({supportLayout:layout([assembly])}));
    const floors=m.pieces.filter(p=>p.application==='floor');assert.ok(floors.every(p=>p.cutLength===360-2*t));
    assert.equal(m.supports.endSeams.length,0);assert.equal(m.supports.bays.filter(b=>b.targetKind==='floor').length,1);
    near(m.totals.floorFt2,original.model.totals.floorFt2);
    assert.ok(m.bad.some(id=>floors.some(p=>p.id===id)));
  }
});

test('support under Floor N belongs to occupied Floor N-1 and unsplit other stories retain their own panels',()=>{
  const {model:m,solids}=complete(state({storyHeights:[96,108,120],supportLayout:layout([wall({supportedFloor:3})])}));
  const walls=solids.parts.filter(p=>p.application==='bearing_wall');assert.ok(walls.every(p=>p.storyIndex===1&&p.supportedFloor===3));
  for(const p of walls){near(Math.min(...p.vertices.map(v=>v[2])),96+m.ft);near(Math.max(...p.vertices.map(v=>v[2])),204+m.ft);}
  assert.ok(m.pieces.filter(p=>p.application==='floor'&&p.storyIndex===0).every(p=>p.cutLength===360-2*t));
  assert.ok(m.pieces.filter(p=>p.application==='floor'&&p.storyIndex===1).every(p=>p.cutLength===180-t));
});

test('manual keep-open conflicts survive model/quantities and support state survives efficiency comparison unchanged',()=>{
  const s=state({supportLayout:layout([wall()],[{id:'stay-open',story:1,x:170,y:40,width:20,depth:40,minHeadroomIn:null}])});
  const snapshot=JSON.stringify(s),{model:m}=complete(s);assert.ok(m.supports.conflicts.length);assert.equal(m.pieces.some(p=>p.application==='bearing_wall'),true);
  const comparison=suggestEfficientDimensions(s,catalog,rules,{maxDeltaIn:0,maxAreaChangePct:0});
  assert.equal(JSON.stringify(s),snapshot);assert.deepEqual(comparison.baseline.state.supportLayout,s.supportLayout);
  comparison.baseline.state.supportLayout.assemblies[0].position=182;assert.equal(JSON.stringify(s),snapshot);
  assert.equal(comparison.structuralApproval,false);
});

test('active recess and support assemblies preserve actual recessed floor and balcony domains',()=>{
  const recessed=state({recess:{front:{depth:48,segment:null,balconyFloor:2,accessRequired:true},back:null}});
  const m=build(recessed,catalog,rules);assert.equal(m.recess.active,true);assert.equal(m.supports.active,false);
  const supported=complete({...recessed,supportLayout:layout([wall()])});
  assert.equal(supported.model.recess.active,true);assert.equal(supported.model.supports.active,true);
  near(supported.model.totals.floorFt2,m.totals.floorFt2);near(supported.model.totals.balconyFt2,m.totals.balconyFt2);
  assert.deepEqual(supported.model.state.recess,recessed.recess);
  const floorRegions=supported.model.regions.filter(r=>r.application==='floor');
  const surfaceArea=floorRegions.reduce((n,r)=>n+(Math.max(...r.polygon.map(p=>p[0]))-Math.min(...r.polygon.map(p=>p[0])))*(Math.max(...r.polygon.map(p=>p[1]))-Math.min(...r.polygon.map(p=>p[1]))),0);
  near(surfaceArea,m.recess.floorAreaPerLevelIn2);
  assert.throws(()=>build({...recessed,supportLayout:layout([wall({position:24})])},catalog,rules),/occupied|recess|interior/i);
});

test('shared support context carries actual recessed plan and roof domains even without an interstory slab',()=>{
  const s=state({storyHeights:[108],recess:{front:{depth:48,segment:{start:48,width:96},balconyFloor:null,accessRequired:true},back:null}});
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width']){
    const context=createSupportContext({...s,roof,ridge,pitch:roof==='flat'?0:6});
    assert.equal(context.floorDomains.length,0);assert.ok(context.occupiedDomains.length);assert.ok(context.occupiedDomains.every(d=>d.storyIndex===0&&d.ownerStoryIndex===0));
    assert.equal(context.baseFloorDomains,context.floorDomains);assert.equal(context.baseRoofDomains,context.roofDomains);assert.equal(context.occupiedPlanDomains,context.occupiedDomains);
    for(const domain of context.roofDomains)for(const p of domain.polygon){const underneath=p.map((v,i)=>v+domain.extrusion[i]);near(underneath[2],context.heightAtWorld(underneath[0],underneath[1]));}
    assert.equal(context.roofDomains.length,roof==='gable'?2:roof==='hip'?4:1);
  }
});

test('legacy floor loads migrate unknown roof snow without conflating or accepting malformed loads',()=>{
  const s=state();s.supportLayout.loads.livePsf=42;s.supportLayout.loads.superimposedDeadPsf=12;
  const old=JSON.parse(saveState(s));delete old.state.supportLayout.loads.snowPsf;
  const notes=[],restored=loadState(JSON.stringify(old),{onMigration:n=>notes.push(n)});
  assert.deepEqual(restored.supportLayout.loads,{livePsf:42,superimposedDeadPsf:12,snowPsf:null});assert.equal(notes.length,1);assert.match(notes[0],/snow.*unknown|snow remains unknown/);
  for(const patch of [{snowPsf:-1},{snowPsf:null,extra:20},{snowPsf:'42'},{snowPsf:Infinity},{snowPsf:undefined}])assert.throws(()=>validate(state({supportLayout:{...layout(),loads:{...s.supportLayout.loads,...patch}}})));
  const bad=structuredClone(old);bad.state.supportLayout.loads.livePsf='42';assert.throws(()=>loadState(JSON.stringify(bad)));
});

test('roof supports retain actual inset plans, roof planes, closed volumes and top-story ownership across roof modes',()=>{
  let cases=0;
  for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const kind of ['bearing_wall','beam_columns'])for(const count of [1,3]){
    const V=ridge==='length'?216:360,partial=kind==='beam_columns';
    const s=state({roof,ridge,pitch:roof==='flat'?0:6,storyHeights:count===1?[108]:[96,108,120],recess:{front:{depth:48,segment:partial?{start:V*.3,width:V*.35}:null,balconyFloor:count===1?null:2,accessRequired:true},back:null}});
    const context=createSupportContext(s),owner=count-1;
    const rect=context.occupiedDomains.filter(d=>d.storyIndex===owner).sort((a,b)=>(b.x1-b.x0)*(b.y1-b.y0)-(a.x1-a.x0)*(a.y1-a.y0))[0];
    const alongX=ridge==='length',start=alongX?rect.x0:rect.y0,end=alongX?rect.x1:rect.y1,position=alongX?rect.y0+(rect.y1-rect.y0)*.3:rect.x0+(rect.x1-rect.x0)*.3;
    const assembly=kind==='bearing_wall'?wall({id:'roof-wall',supportedFloor:'roof',axis:ridge,start,end,position}):beam({id:'roof-beam',supportedFloor:'roof',axis:ridge,start,end,position,columns:[{id:'roof-p1',at:start+8,material:'generic_timber',width:8,depth:8},{id:'roof-p2',at:end-8,material:'glulam',width:8,depth:8}]});
    const baseline=build(s,catalog,rules),original=JSON.stringify(s);s.supportLayout.assemblies=[assembly];
    const {model:m,solids,materials:q}=complete(s);
    assert.equal(m.recess.active,true);assert.deepEqual(m.state.recess,s.recess);assert.equal(m.supports.active,true);
    near(m.totals.floorFt2,baseline.totals.floorFt2);near(m.totals.balconyFt2,baseline.totals.balconyFt2);assert.equal(m.guardOutlines.length,baseline.guardOutlines.length);
    const projectedArea=polygon=>Math.abs(polygon.reduce((sum,p,i)=>sum+p[0]*polygon[(i+1)%polygon.length][1]-p[1]*polygon[(i+1)%polygon.length][0],0))/2;
    near(m.regions.filter(r=>r.application==='roof').reduce((sum,r)=>sum+projectedArea(r.polygon),0),(context.U+2*s.rakeOverhang)*(context.V+2*s.eaveOverhang));
    const supportParts=solids.parts.filter(p=>['bearing_wall','beam','column'].includes(p.application));assert.ok(supportParts.length);
    for(const part of supportParts){
      assert.equal(validateSolid(part).valid,true,`${roof}/${ridge}/${part.id}`);assert.equal(part.supportedFloor,'roof');assert.equal(part.ownerStoryIndex,owner);assert.equal(part.targetKind,'roof');
      for(const p of part.vertices){assert.ok(context.occupiedDomains.some(d=>d.storyIndex===owner&&p[0]>=d.x0-1e-6&&p[0]<=d.x1+1e-6&&p[1]>=d.y0-1e-6&&p[1]<=d.y1+1e-6));assert.ok(p[2]<=context.heightAtWorld(p[0],p[1])+1e-6);}
    }
    assert.ok(m.supports.endSeams.filter(seam=>seam.application==='roof').every(seam=>seam.jointId==='butt'&&seam.splineSpec===null&&seam.participants.length>=2));
    assert.ok(m.review.some(message=>/overhang|unsupported|unresolved/i.test(message)));
    near(q.demandedCltVolumeIn3,solids.totals.cltVolumeIn3);near(q.supportMemberVolumeIn3,solids.totals.supportMemberVolumeIn3);assert.equal(q.structuralStatus,'NOT_EVALUATED');
    if(kind==='beam_columns'){
      const beamParts=supportParts.filter(p=>p.application==='beam'),posts=supportParts.filter(p=>p.application==='column');assert.ok(beamParts.length);assert.equal(posts.length,2);
      for(const part of beamParts){
        const axis=alongX?0:1;near(part.projectedLengthIn,Math.max(...part.vertices.map(p=>p[axis]))-Math.min(...part.vertices.map(p=>p[axis])));near(part.profileLengthIn,part.lengthIn);
        assert.ok(part.assemblyProjectedLengthIn>=part.projectedLengthIn-1e-6);assert.ok(part.assemblyProfileLengthIn>=part.profileLengthIn-1e-6);
        const quantity=q.memberQuantities.find(member=>member.id===part.id);near(quantity.projectedLengthIn,part.projectedLengthIn);near(quantity.profileLengthIn,part.profileLengthIn);
        assert.ok(quantity.profileBeamClearSpansIn.every((span,i)=>span>=quantity.projectedBeamClearSpansIn[i]-1e-6));
      }
      assert.ok(q.memberQuantities.every(member=>member.targetKind==='roof'&&member.ownerStoryIndex===owner&&member.sku===null&&member.stockCount===null));
      for(const post of posts){near(Math.min(...post.vertices.map(p=>p[2])),context.stories[owner].baseZ);assert.ok(post.vertices.some(p=>Math.abs(p[2]-(context.heightAtWorld(p[0],p[1])-16))<1e-6));}
      assert.ok(q.memberQuantities.filter(p=>p.application==='beam').every(member=>member.profileLengthIn>=member.projectedLengthIn-1e-6));
      const rows=csv(m).split('\n'),header=rows[0].split(',');assert.ok(header.includes('projected_member_length_in'));assert.ok(header.includes('profile_member_length_in'));
      assert.ok(rows.slice(1).every(row=>row.split(',').length===header.length));
    }
    const emptyAgain=cloneState(s);emptyAgain.supportLayout.assemblies=[];assert.equal(JSON.stringify(emptyAgain),original);
    cases++;
  }
  assert.equal(cases,32);
});
