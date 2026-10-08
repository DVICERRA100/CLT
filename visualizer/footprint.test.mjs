import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {defaults,cloneState,build,validate,saveState,loadState} from './model.mjs';
import {buildSolids,validateSolid} from './solid.mjs';
import {coplanarContactArea,surfaceTriangles,projectedArea,independentMeshAudit} from './support-view-qa.mjs';
import {inspectFootprintIntersections} from './footprint-mesh-qa.mjs';
import {
  effectiveFootprint,effectiveEnclosure,footprintEdges,enclosureEdges,footprintBounds,
  footprintAreaIn2,rawFootprintAreaIn2,cloneFootprint,validateFootprint,occupiedRectangles,
  expandedFootprintRectangles,footprintWallStrips,rectangleDifference,rectangleUnion,
  resizeFootprint,pushFootprintWall,setFootprintWallLength,setFootprintWallPosition,
  addFootprintStep,footprintPreset,pushEnclosureWall,setEnclosureWallLength,setEnclosureWallPosition,
} from './footprint.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const rules=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));
const near=(actual,expected,tol=1e-6)=>assert.ok(Math.abs(actual-expected)<=tol,`${actual} != ${expected}`);
const rectArea=rects=>rects.reduce((n,r)=>n+(r.x1-r.x0)*(r.y1-r.y0),0);
const make=(patch={})=>Object.assign(cloneState(defaults),patch);
const rectangleCustom=patch=>footprintPreset(make(patch),'rectangle');
const modeled=state=>build(state,catalog,rules);
const deep=value=>JSON.parse(JSON.stringify(value));

test('null outlines preserve rectangular dimensions and existing recessed area semantics',()=>{
  const s=make({recess:{front:{depth:24,segment:null,balconyFloor:null,accessRequired:true},back:null}});
  assert.equal(s.footprint,null);near(footprintAreaIn2(s),360*216);
  assert.deepEqual(effectiveFootprint(s),[[0,0],[360,0],[360,216],[0,216]]);
  assert.equal(projectedArea(effectiveEnclosure(s)),336*216);
  const before=JSON.stringify(s),next=pushEnclosureWall(s,'recess-front-facade-1',12);
  assert.equal(next.footprint,null);assert.equal(next.recess.front.depth,36);assert.equal(JSON.stringify(s),before);
});

test('strict orthogonal validation rejects malformed, touching, clockwise and narrow outlines',()=>{
  const valid=rectangleCustom();assert.equal(validateFootprint(valid),valid.footprint);
  const values=[undefined,{}, {...valid.footprint,extra:true},{...valid.footprint,version:2},
    {...valid.footprint,vertices:[[0,0],[360,1e-10],[360,216],[0,216]]},
    {...valid.footprint,vertices:[...valid.footprint.vertices].reverse()},
    {...valid.footprint,wallIds:['same','same','c','d']},
    {...valid.footprint,wallIds:['spaces not allowed','b','c','d']},
    {...valid.footprint,vertices:[[0,0],[360,0],[360,216],[NaN,216]]},
    {...valid.footprint,vertices:[[0,0],[180,0],[360,0],[360,216],[0,216]],wallIds:['a','b','c','d','e']},
    {version:1,vertices:[[0,0],[360,0],[360,216],[100,216],[100,100],[0,100],[0,150],[200,150],[200,50],[0,50]],wallIds:Array.from({length:10},(_,i)=>`w${i}`)},
  ];
  for(const footprint of values)assert.throws(()=>validateFootprint({...valid,footprint},{wallInsetIn:4.125}));
  assert.throws(()=>validate({...valid,length:361}),/bounds/);
  const narrow={...valid,footprint:{version:1,vertices:[[0,0],[360,0],[360,6],[100,6],[100,216],[0,216]],wallIds:['a','b','c','d','e','f']}};
  assert.throws(()=>validateFootprint(narrow,{wallInsetIn:4.125}),/narrow|intersect|counterclockwise/);
  const sparse=deep(valid);delete sparse.footprint.vertices[1];assert.throws(()=>validateFootprint(sparse),/dense/);
  assert.throws(()=>resizeFootprint(valid,{length:0,width:216}));
});

test('wall IDs and orthogonality survive anchored lengths, inward pushes and envelope scaling',()=>{
  const s=rectangleCustom(),original=JSON.stringify(s),ids=[...s.footprint.wallIds];
  const length=setFootprintWallLength(s,ids[0],384);near(length.length,384);near(footprintEdges(length)[0].length,384);
  const pushed=pushFootprintWall(length,ids[1],24);near(pushed.length,360);
  const moved=setFootprintWallPosition(s,ids[1],300);near(moved.length,300);
  const scaled=resizeFootprint(footprintPreset(s,'l'),{length:480,width:300});
  assert.deepEqual(scaled.footprint.wallIds,footprintPreset(s,'l').footprint.wallIds);validate(scaled);
  near(rawFootprintAreaIn2(scaled),480*300*.84);assert.equal(JSON.stringify(s),original);
  assert.deepEqual(length.footprint.wallIds,ids);assert.deepEqual(pushed.footprint.wallIds,ids);
  assert.throws(()=>pushFootprintWall(s,ids[1],400));assert.throws(()=>setFootprintWallLength(s,ids[0],-1));
  const cloned=cloneFootprint(s.footprint);cloned.vertices[0][0]=3;assert.equal(s.footprint.vertices[0][0],0);
});

test('origin rebasing moves supports, posts and zones together and preserves all conditions',()=>{
  const s=rectangleCustom();s.supportLayout.loads={livePsf:40,superimposedDeadPsf:12,snowPsf:25};
  s.supportLayout.assemblies=[{id:'line',supportedFloor:'roof',kind:'beam_columns',axis:'length',position:80,start:30,end:250,beam:{material:'glulam',width:6,depth:12},columns:[{id:'post',at:50,material:'generic_timber',width:6,depth:8}]}];
  s.supportLayout.keepOpenZones=[{id:'room',story:1,x:100,y:100,width:40,depth:40,minHeadroomIn:null}];
  const next=pushFootprintWall(s,s.footprint.wallIds[3],-12);
  near(next.length,372);assert.equal(footprintBounds(next).x0,0);
  near(next.supportLayout.assemblies[0].start,42);near(next.supportLayout.assemblies[0].end,262);near(next.supportLayout.assemblies[0].columns[0].at,62);
  near(next.supportLayout.keepOpenZones[0].x,112);assert.deepEqual(next.supportLayout.loads,s.supportLayout.loads);assert.deepEqual(next.supportLayout.assemblies[0].beam,s.supportLayout.assemblies[0].beam);
  assert.throws(()=>footprintPreset({...s,supportLayout:{...s.supportLayout,keepOpenZones:[{id:'room',story:1,x:300,y:160,width:20,depth:20,minHeadroomIn:null}]}},'l'),/keep-open zone/);
  const crossing=rectangleCustom();crossing.supportLayout.assemblies=[{id:'cut-out',supportedFloor:'roof',kind:'bearing_wall',axis:'width',position:300,start:20,end:180,layup:'TL300S'}];
  assert.throws(()=>footprintPreset(crossing,'l'),/existing support/);
});

test('Add step creates actual missing area, preserves the original edge and rejects collapsed returns',()=>{
  const s=rectangleCustom(),id=s.footprint.wallIds[0],next=addFootprintStep(s,id,{startIn:90,lengthIn:120,depthIn:48});
  assert.equal(next.footprint.vertices.length,8);assert.equal(next.footprint.wallIds[0],id);assert.equal(new Set(next.footprint.wallIds).size,8);
  near(footprintAreaIn2(next),360*216-120*48);assert.equal(next.length,360);assert.equal(next.width,216);validate(next);
  assert.throws(()=>addFootprintStep(s,id,{startIn:0,lengthIn:120,depthIn:48}));
  assert.throws(()=>addFootprintStep(s,id,{startIn:90,lengthIn:120,depthIn:216}));
  assert.throws(()=>addFootprintStep(s,id,{startIn:90,lengthIn:120,depthIn:Infinity}));
});

test('composed façade and return controls mutate exact source fields with stable actual wall IDs',()=>{
  for(const ridge of ['length','width']){
    const s=make({ridge,storyHeights:[108,96,108],recess:{front:{depth:24,segment:{start:40,width:100},balconyFloor:2,accessRequired:true},back:{depth:18,segment:{start:48,width:72},balconyFloor:3,accessRequired:true}}});
    const before=JSON.stringify(s),facade='recess-front-facade-1',low='recess-front-return-low-1',high='recess-front-return-high-1';
    const push=pushEnclosureWall(s,facade,12);near(push.recess.front.depth,36);assert.equal(push.footprint,null);assert.deepEqual(push.recess.back,s.recess.back);
    const facadeLength=setEnclosureWallLength(s,facade,90);near(enclosureEdges(facadeLength).find(e=>e.id===facade).length,90);assert.equal(facadeLength.recess.front.balconyFloor,2);
    const returnLength=setEnclosureWallLength(s,low,36);near(returnLength.recess.front.depth,36);near(enclosureEdges(returnLength).find(e=>e.id===low).length,36);
    const returnPosition=setEnclosureWallPosition(s,high,160);assert.deepEqual(returnPosition.recess.front.segment,{start:40,width:120});
    const lowPosition=setEnclosureWallPosition(s,low,50);assert.deepEqual(lowPosition.recess.front.segment,{start:50,width:90});
    assert.equal(JSON.stringify(s),before);assert.equal(new Set(enclosureEdges(s).map(e=>e.id)).size,enclosureEdges(s).length);
    assert.throws(()=>setEnclosureWallPosition(s,low,150),/segment|width|clear/);
  }
});

test('custom setback edits reject lengths that the clipped actual façade cannot represent',()=>{
  const s=footprintPreset(make({ridge:'width',recess:{front:{depth:24,segment:{start:40,width:260},balconyFloor:null,accessRequired:true},back:null}}),'l');
  const facade=enclosureEdges(s).find(e=>e.recessPart==='facade');assert.ok(facade);
  // A floorless return cannot be silently extended beyond the current raw wing.
  const next=pushEnclosureWall(s,facade.id,12);assert.equal(next.recess.front.depth,36);
  assert.throws(()=>setEnclosureWallLength(s,facade.id,350),/segment|outline|length/);
});

test('floor decomposition preserves full connected strong-axis spans and exact single-owner wall ring',()=>{
  for(const kind of ['l','stepped'])for(const axis of ['length','width'])for(const ridge of ['length','width']){
    const s=footprintPreset(make({floorAxis:axis,ridge}),kind),t=4.125,inside=occupiedRectangles(s,{wallInsetIn:t,axis}),wall=footprintWallStrips(s,{wallInsetIn:t});
    near(rectArea(inside)+rectArea(wall),footprintAreaIn2(s));
    for(let i=0;i<wall.length;i++)for(let j=i+1;j<wall.length;j++)assert.ok(Math.min(wall[i].x1,wall[j].x1)-Math.max(wall[i].x0,wall[j].x0)<=1e-8||Math.min(wall[i].y1,wall[j].y1)-Math.max(wall[i].y0,wall[j].y0)<=1e-8);
    for(const r of wall)near(r.edge.axis==='length'?r.y1-r.y0:r.x1-r.x0,t);
    for(const r of inside){const q=axis==='length'?0:1,other=1-q,mid=(r.polygon[0][other]+r.polygon[2][other])/2;
      const points=inside.filter(a=>mid>(other===0?a.x0:a.y0)&&mid<(other===0?a.x1:a.y1));
      assert.ok(points.every(a=>a===r||(axis==='length'?a.x0>=r.x1||a.x1<=r.x0:a.y0>=r.y1||a.y1<=r.y0)));
    }
  }
});

test('anisotropic roof overhang expands the raw outline once and keeps missing wing beyond the margin empty',()=>{
  const s=footprintPreset(make(),'l'),expanded=expandedFootprintRectangles(s,{xOutsetIn:12,yOutsetIn:6});
  // L perimeter is unchanged from the envelope rectangle, so this exact dilation
  // has area A+2*x*height+2*y*length+4*x*y despite its reentrant corner.
  near(rectArea(expanded),rawFootprintAreaIn2(s)+24*s.width+12*s.length+4*12*6);
  assert.equal(rectangleDifference([{x0:240,x1:350,y0:150,y1:205}],expanded).length,1);
  assert.equal(rectArea(rectangleUnion(expanded)),rectArea(expanded));
  const recessed=deep(s);recessed.recess.front={depth:24,segment:null,balconyFloor:null,accessRequired:true};
  assert.deepEqual(expandedFootprintRectangles(recessed,{xOutsetIn:12,yOutsetIn:6}),expanded);
});

test('actual L and stepped panels, stock and closed solids follow all roof types, axes and source joints',()=>{
  let cases=0;
  for(const kind of ['l','stepped'])for(const roof of ['gable','shed','flat','hip'])for(const ridge of ['length','width'])for(const joint of ['butt','recessed_spline','half_lap']){
    const state=footprintPreset(make({storyHeights:[108,96],roof,pitch:roof==='flat'?0:6,ridge,joint,eaveOverhang:0,rakeOverhang:0,floorAxis:cases%2?'length':'width'}),kind),m=modeled(state),solids=buildSolids(m);
    for(const part of solids.parts){assert.equal(validateSolid(part).valid,true,`${kind}/${roof}/${ridge}/${joint}/${part.id}`);assert.equal(independentMeshAudit(part).valid,true);}
    assert.equal(m.structuralApproval,false);assert.equal(m.footprintGeometry.structuralApproval,false);assert.ok(m.review.some(x=>x.includes('reentrant')||x.includes('Reentrant')));
    if(joint==='recessed_spline')near(m.joint.plywoodSplineVolumeIn3,solids.totals.splineVolumeIn3,1e-5);
    const floorArea=rectArea(occupiedRectangles(state,{wallInsetIn:m.t}));near(m.recess.floorAreaPerLevelIn2,floorArea);
    if(joint!=='recessed_spline')near(m.floorArea,floorArea);
    if(joint!=='recessed_spline')near(m.pieces.filter(p=>p.application==='roof').reduce((n,p)=>n+projectedArea(p.polygon),0),rawFootprintAreaIn2(state));
    const walls=m.pieces.filter(p=>p.application==='wall');assert.ok(walls.every(p=>p.exteriorSegmentId&&p.strongAxis==='vertical'&&p.exteriorSegmentLengthIn>0));
    for(const p of m.pieces){const stock=m.stocks.find(s=>s.id===p.stockId);if(stock){assert.ok(p.cutWidth<=stock.width+1e-8&&p.cutLength<=stock.length+1e-8);assert.equal(stock.layup,p.layup);}else assert.ok(m.bad.includes(p.id));}
    near(m.roofBlank,Math.max(...m.pieces.filter(p=>p.application==='roof').map(p=>p.cutLength)));
    assert.ok(m.pieces.every(p=>p.cutLength+1e-8>=Math.max(...p.solidPolygon.map(v=>v.reduce((n,x,i)=>n+x*p.lengthAxis[i],0)))-Math.min(...p.solidPolygon.map(v=>v.reduce((n,x,i)=>n+x*p.lengthAxis[i],0)))));
    if(joint==='butt'){
      const roofs=solids.parts.filter(p=>p.application==='roof'),topWalls=solids.parts.filter(p=>p.application==='wall'&&p.storyIndex===1);
      for(const wall of topWalls){const contact=roofs.reduce((n,r)=>n+coplanarContactArea(wall,r),0),top=surfaceTriangles(wall).reduce((n,f)=>n+f.areaIn2,0);
        // Under a compound roof a wall under the valley at an inside corner is seated on one wing: half of each corner cell (at most two per wall) stays a gap, never an overlap.
        if(m.roofWings)assert.ok(contact<=top+1e-5&&top-contact<=m.t*m.t+1e-5,`${kind}/${roof}/${ridge}: ${contact} of ${top}`);else near(contact,top,1e-5);assert.ok(contact>0);}
    }
    cases++;
  }
  assert.equal(cases,48);
});

test('combined custom outline plus both balcony setbacks has exact occupied area, guard participants and roundtrip',()=>{
  const s=footprintPreset(make({storyHeights:[108,96,108],joint:'butt',recess:{front:{depth:24,segment:{start:48,width:72},balconyFloor:2,accessRequired:true},back:{depth:18,segment:{start:48,width:72},balconyFloor:3,accessRequired:true}}}),'l');
  const m=modeled(s),solids=buildSolids(m);near(footprintAreaIn2(s),rawFootprintAreaIn2(s)-24*72-18*72);
  near(m.floorArea,2*rectArea(occupiedRectangles(s,{wallInsetIn:m.t})));assert.ok(m.guardOutlines.length>0);assert.ok(m.guardOutlines.every(g=>g.participantIds.length>0));
  assert.ok(solids.parts.every(p=>validateSolid(p).valid));assert.deepEqual(loadState(saveState(s)),s);assert.deepEqual(modeled(s),m);
  assert.ok(m.partitionConnections.length>0);assert.ok(m.partitionConnections.every(p=>p.operationsModeled===false&&p.structuralApproval===false));
});

test('custom tall walls and long spans withhold stock completeness rather than inventing a splice',()=>{
  const s=footprintPreset(make({storyHeights:[250,250],roof:'shed',pitch:12,joint:'butt'}),'l'),m=modeled(s);
  assert.ok(m.bad.length>0);assert.equal(m.takeoffComplete,false);assert.equal(m.totals.purchasedFt2,null);assert.equal(m.totals.utilization,null);
  assert.ok(m.pieces.filter(p=>p.application==='wall').every(p=>p.strongAxis==='vertical'));assert.equal(m.structuralApproval,false);
});

test('independent finite-polyhedron intersections find zero positive-volume custom assembled collisions without skipping concave machined parts',t=>{
  let cases=0,candidates=0,cellPairs=0,concave=0,max=0;
  for(const kind of ['l','stepped'])for(const roof of ['gable','shed','flat','hip'])for(const joint of ['butt','half_lap','recessed_spline']){
    const state=footprintPreset(make({roof,pitch:roof==='flat'?0:6,joint,storyHeights:[96,108],eaveOverhang:7,rakeOverhang:13}),kind),m=modeled(state),solids=buildSolids(m),audit=inspectFootprintIntersections(m,solids);
    assert.deepEqual(audit.collisions,[],`${kind}/${roof}/${joint}`);assert.equal(audit.skippedPairs,0);cases++;candidates+=audit.candidatePairs;cellPairs+=audit.cellPairChecks;concave+=audit.concaveParts;max=Math.max(max,audit.maxIntersectionVolumeIn3);
  }
  assert.equal(cases,24);assert.ok(candidates>0&&cellPairs>candidates&&concave>0);assert.ok(max<1e-5);
  t.diagnostic(`${cases} exact final-mesh fixtures; ${candidates} positive-AABB candidate pairs; ${cellPairs} convex cell intersections; ${concave} concave parts partitioned and volume-reconciled; 0 skipped pairs; max numerical intersection ${max} in³`);
  const m=modeled(footprintPreset(make({joint:'half_lap'}),'l')),s=buildSolids(m),part=s.parts.find(p=>p.application==='wall'),piece=m.pieces.find(p=>p.id===part.id),duplicate={...part,id:'positive-control'};
  const control=inspectFootprintIntersections({...m,pieces:[...m.pieces,{...piece,id:duplicate.id}]},{parts:[part,duplicate]});
  assert.equal(control.collisions.length,1);near(control.collisions[0].volumeIn3,part.volumeIn3,1e-5);
});
