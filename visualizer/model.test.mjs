import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,build,validate,saveState,loadState,csv,suggest} from './model.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const state=patch=>({...defaults,storyHeights:[...defaults.storyHeights],...patch});
const model=patch=>build(state(patch),catalog,rules);
const near=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,`${a} ≠ ${b}`);
const dot=(a,b)=>a.reduce((n,v,i)=>n+v*b[i],0);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.hypot(...a);
const polygonArea=p=>norm(p.reduce((a,v,i)=>a.map((x,j)=>x+cross(v,p[(i+1)%p.length])[j]),[0,0,0]))/2;

test('canonical v2 schema, finite values, enum ranges and cross-field validation',()=>{
  assert.equal(validate(defaults),defaults);
  assert.equal(defaults.storyHeights.length,1);assert.equal(defaults.splineThickness,.75);assert.equal(defaults.splinePanelGap,.125);
  for(const patch of [{length:NaN},{width:Infinity},{length:47},{width:1201},{storyHeights:[]},{storyHeights:[108,108,108,108,108]},
    {storyHeights:[23]},{storyHeights:[301]},{storyHeights:['108']},{pitch:0},{pitch:19},{roof:'flat',pitch:6},{roof:'unknown'},
    {ridge:'diagonal'},{floorAxis:'vertical'},{wallPly:'other'},{roofPly:'other'},{floorPly:'other'},{joint:'other'},
    {eaveOverhang:-1},{eaveOverhang:61},{rakeOverhang:49},{kerf:-.1},{splineThickness:NaN},{splineThickness:0},{splineThickness:.8},
    {splinePanelGap:NaN},{splinePanelGap:-.01},{splinePanelGap:.251},{openings:true},{height:108},{overhang:12},
    {length:48,width:48,storyHeights:[24],pitch:18,eaveOverhang:48},
    {roof:'hip',storyHeights:[24],pitch:18,eaveOverhang:0,rakeOverhang:48}]) assert.throws(()=>validate(state(patch)),JSON.stringify(patch));
  const missing=state();delete missing.rakeOverhang;assert.throws(()=>validate(missing));
  assert.throws(()=>validate({...state(),storyHeights:Array(2)}));
  validate(state({roof:'flat',pitch:0,eaveOverhang:0,rakeOverhang:0}));
  validate(state({length:48,width:48,storyHeights:[24],pitch:1,eaveOverhang:0,rakeOverhang:0}));
  validate(state({joint:'butt',splineThickness:.5}));validate(state({joint:'half_lap',splineThickness:.75}));
});

test('joint rules are required, sourced dimensions drive geometry, inputs remain unchanged',()=>{
  assert.throws(()=>build(defaults,catalog),/third build argument/);
  const original=JSON.stringify([catalog,rules,defaults]);
  const custom=structuredClone(rules),lap=custom.records.find(r=>r.id==='half_lap');lap.nominal_overlap_in=6;
  const m=build(state({joint:'half_lap'}),catalog,custom);
  assert.equal(m.joint.nominalOverlapIn,6);assert.ok(m.pieces.flatMap(p=>p.operations).every(o=>o.end-o.start===6));
  const customRecess=structuredClone(rules),recess=customRecess.records.find(r=>r.id==='recessed_spline');recess.preferred_recess_depth_in=.5;recess.spline_width_in=7.625;
  const r=build(state({splineThickness:.5,splinePanelGap:0}),catalog,customRecess);
  assert.ok(r.pieces.flatMap(p=>p.operations).every(o=>Math.abs(o.end-o.start-4)<1e-8));
  assert.ok(r.pieces.every(p=>p.operations.every(o=>Math.abs(o.depthEnd*p.thickness-.5)<1e-8)));
  assert.throws(()=>build(state({splineThickness:.6}),catalog,customRecess),/exceeds/);
  assert.equal(JSON.stringify([catalog,rules,defaults]),original);
});

test('default closed-bearing gable: exact datum, corner ownership and conservative raw blanks',()=>{
  const m=model({joint:'butt'});near(m.rise,54);near(m.roofSlope,120*Math.sqrt(1.25));near(m.eaveZ,108);near(m.t,4.125);near(m.rt,6.875);
  assert.equal(m.bad.length,0);assert.equal(m.structuralApproval,false);assert.equal(m.lookupRevision,'1.0.1');
  const sides=m.pieces.filter(p=>p.regionId.startsWith('story-1-side'));
  for(const p of sides){assert.equal(p.clipPlanes.length,2);near(p.cutLength,108+m.t*.5);assert.ok(p.solidPolygon.some(v=>v[2]>108));}
  const ends=m.pieces.filter(p=>p.application==='gable');
  for(const p of ends) for(const v of p.polygon) assert.ok(v[1]>=m.t-1e-8&&v[1]<=m.V-m.t+1e-8);
  near(m.pieces.filter(p=>p.application==='wall').reduce((a,p)=>a+p.area,0),2*(m.U+m.V-2*m.t)*108);
  near(ends.reduce((a,p)=>a+p.area,0),m.V*m.rise-2*m.t*m.t*.5);
  assert.ok(m.assumptions.some(a=>a.includes('bevel/seat')));
  assert.ok(m.joint.excludedJoints.some(s=>s.includes('bearing')));
});

test('eave and rake overhangs act independently in both ridge directions including zero',()=>{
  for(const ridge of ['length','width'])for(const [eave,rake] of [[0,0],[12,0],[0,12],[48,7]]){
    const m=model({ridge,eaveOverhang:eave,rakeOverhang:rake,joint:'butt'});const roofs=m.pieces.filter(p=>p.application==='roof');
    const u=ridge==='length'?0:1,v=1-u;
    near(Math.min(...roofs.flatMap(p=>p.polygon.map(x=>x[u]))),-rake);
    near(Math.max(...roofs.flatMap(p=>p.polygon.map(x=>x[u]))),m.U+rake);
    near(Math.min(...roofs.flatMap(p=>p.polygon.map(x=>x[v]))),-eave);
    near(Math.max(...roofs.flatMap(p=>p.polygon.map(x=>x[v]))),m.V+eave);
    near(roofs.reduce((n,p)=>n+p.area,0),(m.U+2*rake)*(m.V+2*eave)/m.cos);
  }
});

test('seams reference allocated coverage edges and sourced complementary half-lap clearances',()=>{
  for(const roof of ['gable','shed','flat','hip']){
    const a=model({roof,pitch:roof==='flat'?0:6,joint:'butt'}),m=model({roof,pitch:roof==='flat'?0:6,joint:'half_lap'});
    near(a.totals.installedFt2,m.totals.installedFt2);assert.ok(m.seams.length);
    for(const j of m.seams){
      assert.equal(j.participants.length,2);near(j.length,norm(sub(j.points[1],j.points[0])));assert.ok(j.length>0);
      const ps=j.participants.map(q=>m.pieces.find(p=>p.id===q.pieceId));assert.ok(ps.every(Boolean));
      assert.equal(ps[0].regionId,ps[1].regionId);
      const ops=ps.map(p=>p.operations.find(o=>j.operationIds.includes(o.id)));
      assert.deepEqual(ops.map(o=>[o.depthStart,o.depthEnd]),[[0,.5],[.5,1]]);
      near(ops[1].start-ops[0].start,.25);near(ops[1].end-ops[0].end,.25);near(ops[0].end-ops[0].start,4);
      near(m.joint.nominalOverlapIn,4);near(m.joint.effectiveOverlapIn,3.75);near(j.fit.horizontalClearanceIn,.25);
      for(const q of j.participants)assert.ok(q.edge?.length===2);
      assert.ok(ops.every(o=>o.source.provenance.length&&o.status==='conceptual'));
    }
    assert.equal(m.joint.edgeProfileOperations,2*m.seams.length);
    assert.ok(m.pieces.every(p=>p.cutWidth<=92+1e-8));
  }
});

test('recess depth does not infer spline thickness; known splines remain separate conceptual plywood',()=>{
  const m=model({splineThickness:null});assert.equal(m.joint.plywoodSplineVolumeIn3,null);assert.equal(m.totals.splineStockCount,null);
  assert.ok(m.seams.every(j=>j.splineSpec.thickness===null&&j.splineSpec.extrusion===null&&j.splineSpec.status==='unresolved'));
  for(const j of m.seams)for(const q of j.participants){const p=m.pieces.find(p=>p.id===q.pieceId),o=p.operations.find(o=>j.operationIds.includes(o.id));near(o.depthEnd*p.thickness,.75);near(o.end-o.start,4);}
  const known=model({splineThickness:.5});assert.ok(known.joint.plywoodSplineVolumeIn3>0);assert.equal(known.joint.plywoodSplineStockCount,null);
  assert.ok(known.seams.every(j=>j.splineSpec.status==='conceptual'&&j.splineSpec.stockSpliceStatus==='unresolved'));
  assert.ok(known.seams.every(j=>j.splineSpec.residualDepthClearanceIn===.25&&j.splineSpec.placementAssumption.includes('Front-flush')));
  assert.ok(m.seams.every(j=>j.splineSpec.residualDepthClearanceIn===null));
  assert.equal(known.joint.source.sourceEdgeHoldIn,4);assert.equal(known.joint.source.recessAllocationIn,4);
  assert.ok(known.joint.source.interpretation.includes('own panel edge'));
  assert.equal(known.joint.source.geometryRevision,'source-clearance-1');
  near(known.totals.splineVolumeIn3,known.seams.reduce((n,j)=>n+polygonArea(j.splineSpec.polygon)*.5,0));
  const butt=model({joint:'butt'});assert.equal(butt.totals.splineVolumeIn3,0);assert.equal(butt.totals.edgeProfileOperations,0);
  assert.ok(butt.seams.every(j=>j.splineSpec===null));
});

test('per-story clear heights and inset interstory floors derive elevations and direction without ground slab',()=>{
  for(const floorPly of ['TL300S','TL500S','TL700S'])for(const floorAxis of ['length','width']){
    const m=model({storyHeights:[96,108,120],floorPly,floorAxis,joint:'butt'});
    assert.equal(m.stories.length,3);near(m.stories[0].baseZ,0);near(m.stories[0].clearTopZ,96);
    near(m.stories[1].baseZ,96+m.ft);near(m.stories[1].clearTopZ,204+m.ft);near(m.eaveZ,324+2*m.ft);
    const floors=m.pieces.filter(p=>p.application==='floor');assert.ok(floors.length);
    assert.deepEqual([...new Set(floors.map(p=>p.regionId))],['floor-1','floor-2']);
    near(floors.reduce((n,p)=>n+p.area,0),2*(m.state.length-2*m.t)*(m.state.width-2*m.t));
    for(const p of floors){assert.equal(p.layup,floorPly);assert.equal(p.strongAxis,floorAxis);near(p.extrusion[2],-m.ft);for(const v of p.polygon){assert.ok(v[0]>=m.t-EPSILON&&v[0]<=m.state.length-m.t+EPSILON);assert.ok(v[1]>=m.t-EPSILON&&v[1]<=m.state.width-m.t+EPSILON);}}
    for(const p of m.pieces.filter(p=>p.application==='wall'&&p.storyIndex===0)){near(Math.min(...p.polygon.map(v=>v[2])),0);near(Math.max(...p.polygon.map(v=>v[2])),96+m.ft);}
  }
  assert.equal(model().pieces.filter(p=>p.application==='floor').length,0);
});
const EPSILON=1e-7;

test('all roof kinds have actual minimum-plane regions and conservative geometric blanks',()=>{
  for(const ridge of ['length','width'])for(const roof of ['gable','shed','flat','hip'])for(const joint of ['butt','half_lap','recessed_spline']){
    const m=model({ridge,roof,joint,pitch:roof==='flat'?0:9,eaveOverhang:7,rakeOverhang:0,wallPly:'TL700S'});
    const roofs=m.pieces.filter(p=>p.application==='roof');const regionCount=new Set(roofs.map(p=>p.regionId)).size;
    assert.equal(regionCount,roof==='gable'?2:roof==='hip'?4:1);
    near(m.rise,roof==='flat'?0:roof==='shed'?m.V*.75:Math.min(roof==='hip'?m.U:m.V,m.V)*.75/2);
    near(m.regions.filter(r=>r.application==='roof').reduce((n,r)=>n+polygonArea(r.polygon)*m.cos,0),m.U*(m.V+14));
    const projectedCltArea=roofs.reduce((n,p)=>n+p.area*m.cos,0);
    if(joint==='recessed_spline')assert.ok(projectedCltArea<m.U*(m.V+14));else near(projectedCltArea,m.U*(m.V+14));
    for(const p of m.pieces){
      assert.ok(p.polygon.length>=3&&p.solidPolygon.length>=3);assert.ok(p.area>0&&p.cutWidth>0&&p.cutLength>0);
      near(norm(p.widthAxis),1);near(dot(p.widthAxis,p.extrusion),0);
      assert.ok(dot(cross(sub(p.solidPolygon[1],p.solidPolygon[0]),sub(p.solidPolygon[2],p.solidPolygon[0])),p.extrusion)<0);
      for(let i=0;i<p.solidPolygon.length;i++)assert.ok(norm(sub(p.solidPolygon[i],p.solidPolygon[(i+1)%p.solidPolygon.length]))>EPSILON);
      const normal=cross(sub(p.solidPolygon[1],p.solidPolygon[0]),sub(p.solidPolygon[2],p.solidPolygon[0]));
      for(const v of p.solidPolygon)near(dot(normal,sub(v,p.solidPolygon[0])),0,1e-4);
      const vertices=[...p.solidPolygon,...p.solidPolygon.map(v=>v.map((x,i)=>x+p.extrusion[i]))];
      const widths=vertices.map(v=>dot(v,p.widthAxis)),lengths=vertices.map(v=>dot(v,p.lengthAxis));
      assert.ok(Math.max(...widths)-Math.min(...widths)<=p.cutWidth+EPSILON);
      assert.ok(Math.max(...lengths)-Math.min(...lengths)<=p.cutLength+EPSILON);
    }
    for(const p of roofs){
      for(const vertex of p.polygon){const u=vertex[ridge==='length'?0:1],v=vertex[ridge==='length'?1:0];const underside=vertex[2]+p.extrusion[2];near(underside,Math.min(...m.roofPlanes.map(q=>q.a*u+q.b*v+q.c)));}
    }
  }
});

test('packing assignments do not overlap; purchases reconcile with blanks, kerf and leftover rectangles',()=>{
  for(const joint of ['butt','half_lap','recessed_spline']){
    const m=model({joint});assert.equal(m.takeoffComplete,true);assert.equal(m.bad.length,0);
    near(m.totals.installedFt2+m.totals.reusableFt2+m.totals.scrapFt2,m.totals.purchasedFt2);
    near(m.totals.blankFt2+m.totals.kerfFt2+m.offcuts.reduce((n,p)=>n+p.area/144,0),m.totals.purchasedFt2);
    assert.ok(m.totals.kerfFt2>=0);assert.ok(m.totals.rawBlankDemandFt2>=m.totals.installedFt2);
    for(const st of m.stocks){for(const a of st.assignments){assert.ok(a.x>=0&&a.y>=0&&a.x+a.width<=st.width+EPSILON&&a.y+a.length<=st.length+EPSILON);}
      for(let i=0;i<st.assignments.length;i++)for(let j=i+1;j<st.assignments.length;j++){const a=st.assignments[i],b=st.assignments[j];assert.ok(a.x+a.width<=b.x+EPSILON||b.x+b.width<=a.x+EPSILON||a.y+a.length<=b.y+EPSILON||b.y+b.length<=a.y+EPSILON);}}
  }
});

test('infeasible span or tall wall stays unsplit and withholds complete takeoff metrics',()=>{
  const m=model({width:600,storyHeights:[240]});assert.ok(m.bad.length);assert.equal(m.takeoffComplete,false);
  for(const field of ['purchasedFt2','blankFt2','scrapFt2','reusableFt2','kerfFt2','utilization','stockCount'])assert.equal(m.totals[field],null,field);
  assert.ok(m.totals.unassignedInstalledFt2>0);assert.ok(m.totals.partialPurchasedFt2>0);
  assert.ok(m.pieces.filter(p=>m.bad.includes(p.id)).every(p=>p.stockId===null&&p.sku===null));
  const floor=model({storyHeights:[96,96],floorAxis:'length'});assert.ok(floor.bad.some(id=>floor.pieces.find(p=>p.id===id).application==='floor'));
  assert.ok(floor.pieces.filter(p=>p.application==='floor').every(p=>p.cutLength===floor.state.length-2*floor.t));
});

test('deterministic build, explicit source-clearance migration, v2 round trip and honest CSV',()=>{
  const m=model();for(let i=0;i<5;i++)assert.deepEqual(model(),m);
  assert.deepEqual(loadState(saveState(defaults)),defaults);assert.equal(JSON.parse(saveState(defaults)).format,'sterling-shell-v2');
  const legacy={length:360,width:216,height:120,pitch:8,overhang:0,ridge:'width',roof:'gable',wallPly:'TL700S',roofPly:'TL300S',kerf:.25,joint:'half_lap'};
  const migrated=loadState(JSON.stringify({format:'sterling-shell-v1',units:'inches',catalogVersion:'1.0.0',state:legacy}));
  assert.deepEqual(migrated,{...defaults,length:360,width:216,storyHeights:[120],pitch:8,eaveOverhang:0,rakeOverhang:0,ridge:'width',roof:'gable',wallPly:'TL700S',roofPly:'TL300S',kerf:.25,joint:'half_lap',splineThickness:null,splinePanelGap:0});
  assert.throws(()=>loadState(JSON.stringify({format:'sterling-shell-v1',units:'inches',catalogVersion:'1.0.0',state:{...legacy,eaveOverhang:2}})));
  assert.throws(()=>loadState(JSON.stringify({format:'sterling-shell-v2',units:'feet',catalogVersion:'1.0.0',state:defaults})));
  assert.throws(()=>loadState(JSON.stringify({format:'sterling-shell-v2',units:'inches',catalogVersion:'2.0.0',state:defaults})));
  assert.equal(csv(m).split('\n').length,m.pieces.length+1);assert.ok(csv(m).includes('net_coverage_ft2'));assert.ok(csv(m).includes('raw_blank_ft2'));
  assert.deepEqual(suggest(defaults).storyHeights,defaults.storyHeights);assert.equal(suggest(defaults).wallPly,defaults.wallPly);
});


test('nominal plywood is an explicit assumption with unresolved actual fit and legacy unknowns preserved',()=>{
  const m=model();near(m.joint.horizontalClearanceIn,.1875);near(m.joint.panelGapIn,.125);near(m.joint.residualDepthClearanceIn,0);
  assert.equal(m.joint.plywoodActualThicknessStatus,'unverified');assert.equal(m.joint.fabricationStatus,'unresolved');
  assert.equal(m.joint.source.panelGapAssumption.manufacturerFixedValue,false);
  assert.ok(m.review.some(r=>r.includes('Zero nominal depth clearance')));
  for(const seam of m.seams){assert.equal(seam.splineSpec.thicknessSource.kind,'nominal_assumption');assert.equal(seam.splineSpec.thicknessSource.actualThicknessStatus,'unverified');near(seam.fit.horizontalClearanceIn,.1875);near(seam.fit.pocketWidthIn,8.125);}
  const old=JSON.parse(saveState(state({splineThickness:null})));delete old.state.splinePanelGap;const notes=[];
  const migrated=loadState(JSON.stringify(old),{onMigration:message=>notes.push(message)});assert.equal(migrated.splineThickness,null);near(migrated.splinePanelGap,0);
  assert.equal(notes.length,1);assert.equal(typeof notes[0],'string');assert.match(notes[0],/reinterpreted/);
  const newNotes=[];assert.deepEqual(loadState(saveState(defaults),{onMigration:n=>newNotes.push(n)}),defaults);assert.equal(newNotes.length,0);
});

test('literal source shoulder and clearance limit fields are consumed and incompatible rules rejected',()=>{
  const custom=structuredClone(rules);custom.records.find(r=>r.id==='half_lap').shoulder_clearance_in=.5;
  const m=build(state({joint:'half_lap'}),catalog,custom);near(m.joint.effectiveOverlapIn,3.5);near(m.joint.horizontalClearanceIn,.5);
  for(const change of [{recess_width_in:3.875},{panel_gap_max_in:.1},{spline_edge_clearance_min_in:.2}]){
    const r=structuredClone(rules);Object.assign(r.records.find(r=>r.id==='recessed_spline'),change);assert.throws(()=>build(state(),catalog,r));
  }
  const missing=structuredClone(rules);delete missing.records.find(r=>r.id==='half_lap').shoulder_clearance_in;assert.throws(()=>build(state({joint:'half_lap'}),catalog,missing));
});
