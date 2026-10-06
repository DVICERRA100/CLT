import test from 'node:test';
import assert from 'node:assert/strict';
import {builderRectangle,builderPointInPolygon,builderSegmentDistance,builderPolygonArea,builderGestureCommand,builderPreviewCommand} from './builder-canvas.mjs';
import {createBuilderProject,applyBuilderCommand,getFloor,builderSignature,snapBuilderPoint} from './builder-model.mjs';
import {viewerPieceVisible,viewerPresetDirection,viewerSelectionDetails} from './viewer.mjs';
import {enclosureEdges} from './footprint.mjs';
import * as canvasApi from './builder-canvas.mjs';
import * as viewerApi from './viewer.mjs';

test('reversed rectangle gestures create a closed counterclockwise boundary in inches',()=>{
  const polygon=builderRectangle([180,144],[60,48]);
  assert.deepEqual(polygon,[[60,48],[180,48],[180,144],[60,144]]);
  assert.equal(builderPolygonArea(polygon)/144,80);
  assert.ok(builderPointInPolygon([120,96],polygon));
  assert.equal(builderPointInPolygon([0,0],polygon),false);
});

test('screen segment distance selects the body and clamps to endpoints',()=>{
  assert.deepEqual(builderSegmentDistance([5,3],[0,0],[10,0]),{distance:3,t:.5});
  assert.deepEqual(builderSegmentDistance([13,4],[0,0],[10,0]),{distance:5,t:1});
  assert.deepEqual(builderSegmentDistance([3,4],[0,0],[0,0]),{distance:5,t:0});
});

test('draw gestures generate orthogonal wall commands and room intent without changing baseline',()=>{
  const p=createBuilderProject(),signature=builderSignature(p);
  const wall=builderGestureCommand(p,1,{kind:'wall',start:[48,48]},[181,58]);
  assert.deepEqual(wall,{type:'addWall',level:1,a:[48,48],b:[181,48]});
  const room=builderGestureCommand(p,1,{kind:'room',start:[48,48]},[168,144]);
  assert.equal(builderPreviewCommand(p,room).valid,true);
  assert.equal(builderSignature(p),signature);
});

test('wall body and endpoint gestures retain identity and constrain the orthogonal axis',()=>{
  let p=applyBuilderCommand(createBuilderProject(),{type:'addWall',level:1,a:[48,60],b:[180,60]});
  const wall=getFloor(p,1).walls.find(w=>w.source==='drawn');
  const move=builderGestureCommand(p,1,{kind:'moveWall',start:[110,60],object:wall},[128,84]);
  assert.deepEqual(move,{type:'moveWall',level:1,id:wall.id,delta:[0,24]});
  const stretch=builderGestureCommand(p,1,{kind:'stretchWall',start:wall.b,object:wall,end:'b'},[204,102]);
  assert.deepEqual(stretch,{type:'stretchWall',level:1,id:wall.id,end:'b',point:[204,60]});
  assert.equal(builderPreviewCommand(p,stretch).valid,true);
});

test('pointer projection noise is normalized equally at both wall endpoints',()=>{
 const p=createBuilderProject();
 const c=builderGestureCommand(p,1,{kind:'wall',start:[30.249997944831847,213.12500017034728]},[215.874998,213.1250001]);
 assert.deepEqual(c.a,[30.25,213.125]);assert.deepEqual(c.b,[215.875,213.125]);
});

test('column motion keeps the cursor grab offset, including Alt unsnapped coordinates',()=>{
  const p=createBuilderProject(),object={id:'column-100',point:[60,60],width:6,depth:6};
  const point=snapBuilderPoint(p,1,[98.125,108.375],{enabled:true,grid:12,altKey:true}).point;
  assert.deepEqual(builderGestureCommand(p,1,{kind:'moveColumn',start:[63,62],object},point),{type:'moveColumn',level:1,id:object.id,point:[95.125,106.375]});
});

test('keep-open collision preview rejects before a command can mutate baseline',()=>{
  const p=applyBuilderCommand(createBuilderProject(),{type:'addZone',level:1,a:[60,60],b:[120,120],name:'Stairs'}),before=builderSignature(p);
  const check=builderPreviewCommand(p,{type:'addColumn',level:1,point:[90,90]});
  assert.equal(check.valid,false);assert.match(check.message,/keep.open|zone|Stairs/i);
  assert.equal(builderSignature(p),before);
});

test('exterior gesture uses stable enclosure ID and inward-positive displacement',()=>{
  const p=createBuilderProject(),wall=getFloor(p,1).walls.find(w=>w.source==='exterior'),edge=enclosureEdges(p.shell).find(e=>e.id===wall.exteriorId);
  const start=wall.a.map((v,i)=>(v+wall.b[i])/2),end=start.map((v,i)=>v+edge.inwardNormal[i]*12);
  const command=builderGestureCommand(p,1,{kind:'moveExterior',start,object:wall},end);
  assert.deepEqual(command,{type:'moveExterior',id:wall.exteriorId,offsetIn:12});
  assert.equal(builderPreviewCommand(p,command).valid,true);
});

test('floor cutaway hides roof, gables and all higher occupied stories',()=>{
  const options={floorMode:'builder',floorLevel:2,roofVisible:true,lowerContext:false};
  assert.equal(viewerPieceVisible({application:'wall',storyIndex:0},options),false);
  assert.equal(viewerPieceVisible({application:'wall',storyIndex:1},options),true);
  assert.equal(viewerPieceVisible({application:'wall',storyIndex:2},options),false);
  assert.equal(viewerPieceVisible({application:'floor',storyIndex:0},options),true);
  assert.equal(viewerPieceVisible({application:'column',storyIndex:1,ownerStoryIndex:0,floorLevel:2},options),true);
  for(const application of ['roof','gable'])assert.equal(viewerPieceVisible({application,storyIndex:1},options),false);
  assert.equal(viewerPieceVisible({application:'wall',storyIndex:0},{...options,lowerContext:true}),true);
  assert.equal(viewerPieceVisible({application:'wall',storyIndex:2},{...options,lowerContext:true}),false);
});

test('cube supports faces, twelve edges and eight corners without ambiguous directions',()=>{
  const faces=['top','bottom','front','back','left','right'];for(const name of faces)assert.ok(viewerPresetDirection(name));
  const edges=['top-front','top-back','top-left','top-right','bottom-front','bottom-back','bottom-left','bottom-right','front-left','front-right','back-left','back-right'];
  for(const name of edges)assert.ok(viewerPresetDirection(name),name);
  for(const z of ['top','bottom'])for(const x of ['left','right'])for(const y of ['front','back'])assert.ok(viewerPresetDirection(`${z}-${y}-${x}`));
  assert.equal(viewerPresetDirection('left-right'),null);assert.equal(viewerPresetDirection('banana'),null);
  assert.deepEqual(viewerPresetDirection('front-top-right'),[1,-1,1]);
});

test('physical picking retains architectural identity through construction changes',()=>{
  for(const application of ['wall','column','beam']){
    const result=viewerSelectionDetails({ownerId:'physical-1',part:{application,architecturalId:'wall-8',architecturalKind:'wall',floorLevel:2}});
    assert.equal(result.architecturalId,'wall-8');assert.equal(result.architecturalKind,'wall');assert.equal(result.floorLevel,2);
  }
});

test('support drags preserve source assembly identity and exact two-axis translation',()=>{
  const p=createBuilderProject(),object={id:'retained-beam',kind:'beam_columns',axis:'width',position:144,start:24,end:192,columns:[{id:'retained-post',at:36}]},before=JSON.stringify(object);
  assert.deepEqual(builderGestureCommand(p,1,{kind:'moveSupport',start:[147.125,39.5],object},[159.375,52.875]),{type:'moveSupport',level:1,id:'retained-beam',delta:[12.25,13.375]});
  assert.equal(JSON.stringify(object),before);
});

test('whole-house inspection displays every real roof, gable, floor and support while cutaway remains independent',()=>{
  const floor=canvasApi.builderInspectionOptions('floor',2,true),house=canvasApi.builderInspectionOptions('house',2,true);
  assert.deepEqual(floor,{floorMode:'builder',floorLevel:2,lowerContext:true,roofVisible:false});
  for(const application of ['roof','gable','floor','beam','column','wall'])assert.equal(viewerPieceVisible({application,storyIndex:2,ownerStoryIndex:2},house),true,application);
  assert.equal(viewerPieceVisible({application:'roof',storyIndex:2},floor),false);
  assert.throws(()=>canvasApi.builderInspectionOptions('unknown',2),/inspection/i);
});

test('physical picking resolves source supports before generic parts and preserves their occupied owner floor',()=>{
  const project=createBuilderProject();project.shell.supportLayout.assemblies=[{id:'retained',kind:'beam_columns',supportedFloor:'roof'}];
  assert.deepEqual(canvasApi.builderPhysicalSelection(project,{id:'retained-post',supportAssemblyId:'retained',floorLevel:1},1),{kind:'support',id:'retained',level:1});
  assert.deepEqual(canvasApi.builderPhysicalSelection(project,{id:'roof-panel',application:'roof'},1),{kind:'part',id:'roof-panel',level:1});
  const wall=getFloor(project,1).walls[0];
  assert.deepEqual(canvasApi.builderPhysicalSelection(project,{id:'panel',architecturalId:wall.id,architecturalKind:'wall',floorLevel:1},1),{kind:'exterior',id:wall.id,level:1});
});

test('persistent concerns resolve actual affected geometry and never invent a global marker',()=>{
  const project=applyBuilderCommand(createBuilderProject(),{type:'addWall',level:1,a:[48,60],b:[180,60]}),wall=getFloor(project,1).walls.find(w=>w.source==='drawn');
  const built={model:{stories:[{baseZ:0,wallTopZ:108}],pieces:[{id:'roof-panel',application:'roof'}]},solids:{parts:[{id:'roof-panel-solid',pieceId:'roof-panel',application:'roof',vertices:[[0,0,108],[24,0,120],[24,24,120],[0,24,108]]}]}};
  const findings=[{id:'global',title:'Structural design is not evaluated',objectIds:[]},{id:'missing',title:'Missing transfer',objectIds:['invented-location']},{id:'wall-concern',title:'Candidate support needs a transfer strategy',objectIds:[wall.id]},{id:'roof-concern',title:'Roof stock fit',severity:'required',objectIds:['roof-panel']}];
  const before=JSON.stringify({project,built,findings}),targets=canvasApi.builderSpatialTargets(project,built,findings);
  assert.deepEqual(targets.map(t=>t.objectId),[wall.id,'roof-panel']);
  assert.deepEqual(targets[0].point,[114,60,108]);assert.equal(targets[0].label,findings[2].title);assert.deepEqual(targets[0].selection,{kind:'wall',id:wall.id,level:1});
  assert.deepEqual(targets[1].point,[12,12,114]);assert.equal(targets[1].selection.kind,'part');
  assert.equal(JSON.stringify({project,built,findings}),before);
});

test('mobile viewport fit places the physical projected bounds wholly above the inspector',()=>{
  const fit=viewerApi.viewerViewportFit({width:390,height:662,usableViewport:{left:16,top:24,width:358,height:190},halfWidth:180,halfHeight:108});
  const worldPerPixel=fit.frustumHeight/662,center=[195-fit.targetOffset[0]/worldPerPixel,331+fit.targetOffset[1]/worldPerPixel];
  assert.ok(Math.abs(center[0]-195)<1e-9&&Math.abs(center[1]-119)<1e-9);
  assert.ok(center[0]-180/worldPerPixel>=16);assert.ok(center[0]+180/worldPerPixel<=374);
  assert.ok(center[1]-108/worldPerPixel>=24);assert.ok(center[1]+108/worldPerPixel<=214);
  const side=viewerApi.viewerViewportFit({width:1280,height:900,usableViewport:{left:0,top:0,width:850,height:900},halfWidth:180,halfHeight:108});
  assert.ok(side.targetOffset[0]>0);assert.equal(side.targetOffset[1],0);
});

test('physical pick metadata includes retained support ID and occupied floor for support members and slabs',()=>{
  const support=viewerSelectionDetails({ownerId:'source-post',part:{application:'column',supportAssemblyId:'source-assembly',ownerStoryIndex:0,storyIndex:1}});
  assert.equal(support.supportAssemblyId,'source-assembly');assert.equal(support.floorLevel,1);
  assert.equal(viewerSelectionDetails({ownerId:'slab',part:{application:'floor',storyIndex:0}}).floorLevel,2);
});

test('proposed ghosts include only changed physical members visible in the current inspection',()=>{
  const part=(id,architecturalId,x,application='beam')=>({id,pieceId:id,architecturalId,application,floorLevel:1,vertices:[[x,0,0],[x+6,0,108]]});
  const baseline={solids:{parts:[part('edited-post','wall-edited',30),part('retained-post','wall-retained',60)]}},candidate={model:{pieces:[]},solids:{parts:[part('edited-post','wall-edited',36),part('retained-post','wall-retained',60),part('roof-piece','roof',0,'roof')]}};
  const before=JSON.stringify({baseline,candidate}),options=canvasApi.builderInspectionOptions('floor',1);
  assert.deepEqual(canvasApi.builderGhostParts(baseline,candidate,{changedIds:['wall-edited'],options}).map(p=>p.id),['edited-post']);
  assert.deepEqual(canvasApi.builderGhostParts(baseline,candidate,{options}).map(p=>p.id),['edited-post']);
  assert.deepEqual(canvasApi.builderGhostParts(baseline,candidate,{changedIds:['invented'],options}),[]);
  assert.equal(JSON.stringify({baseline,candidate}),before);
});

test('roof-joint concerns focus the real top-floor joint rather than the active editing floor',()=>{
  const project=createBuilderProject();project.shell.storyHeights.push(108);project.architecture.floors.push({...structuredClone(project.architecture.floors[0]),id:'floor-2',level:2,walls:[]});
  const built={model:{pieces:[{id:'roof-a',application:'roof'}],seams:[{id:'roof-joint',participants:['roof-a'],points:[[12,24,216],[36,24,228]]}]},solids:{parts:[]}};
  const [target]=canvasApi.builderSpatialTargets(project,built,[{id:'connection',title:'Roof connection remains unresolved',objectIds:['roof-joint']}]);
  assert.deepEqual(target.selection,{kind:'part',id:'roof-joint',level:2});assert.deepEqual(target.point,[24,24,222]);
});

test('dense mobile concerns form one deterministic control retaining every finding and real object',()=>{
  const markers=Array.from({length:11},(_,i)=>({objectId:`wall-${i}`,screen:[160+(i%3)*15,70+Math.floor(i/3)*12],anchorScreen:[130+(i%3)*15,100+Math.floor(i/3)*12],findingIds:[`finding-${i}`],severity:'unverified',selection:{kind:'wall',id:`wall-${i}`,level:i<5?1:2}})),before=JSON.stringify(markers),options={viewport:{left:0,top:0,width:390,height:206}};
  const groups=canvasApi.builderGroupFindingMarkers(markers,options);
  assert.equal(groups.length,1);assert.equal(groups[0].count,11);assert.deepEqual(groups[0].findingIds.slice().sort(),markers.map(m=>m.findingIds[0]).sort());
  assert.deepEqual(groups[0].markers.map(m=>m.objectId).sort(),markers.map(m=>m.objectId).sort());
  assert.deepEqual(canvasApi.builderGroupFindingMarkers([...markers].reverse(),options),groups);assert.equal(JSON.stringify(markers),before);
});

test('separate desktop concern buttons keep their locations and an isolated required concern remains distinct',()=>{
  const markers=[{objectId:'wall-a',screen:[100,100],findingIds:['a'],severity:'unverified'},{objectId:'wall-b',screen:[300,100],findingIds:['b'],severity:'required'},{objectId:'wall-c',screen:[600,300],findingIds:['c'],severity:'unverified'}];
  const groups=canvasApi.builderGroupFindingMarkers(markers,{viewport:{left:0,top:0,width:1280,height:900}});
  assert.equal(groups.length,3);for(const marker of markers){const group=groups.find(g=>g.markers[0].objectId===marker.objectId);assert.equal(group.count,1);assert.deepEqual(group.screen,marker.screen);}
});

test('selected concern remains reachable beside its drag handle while grouped controls stay inside the usable canvas',()=>{
  const markers=Array.from({length:6},(_,i)=>({objectId:`support-${i}`,screen:[170+i*4,65+i*3],findingIds:[`support-finding-${i}`],severity:'unverified'})),handle={screen:[140,95],radius:20},viewport={left:16,top:12,width:358,height:182};
  const groups=canvasApi.builderGroupFindingMarkers(markers,{viewport,selectedId:'support-0',handles:[handle]}),selected=groups.find(g=>g.markers.some(m=>m.objectId==='support-0'));
  assert.equal(selected.count,1);assert.equal(groups.length,2);assert.ok(Math.hypot(...selected.screen.map((v,i)=>v-handle.screen[i]))>=selected.radius+handle.radius+4);
  for(const group of groups){assert.ok(group.screen[0]-group.radius>=viewport.left&&group.screen[0]+group.radius<=viewport.left+viewport.width);assert.ok(group.screen[1]-group.radius>=viewport.top&&group.screen[1]+group.radius<=viewport.top+viewport.height);}
  assert.ok(Math.hypot(...groups[0].screen.map((v,i)=>v-groups[1].screen[i]))>=groups[0].radius+groups[1].radius+4);
});

test('the grouped location chooser fits within a 206-pixel canvas at every corner',()=>{
  const viewport={left:16,top:12,width:358,height:182};
  for(const anchor of [[16,12],[374,12],[16,194],[374,194]]){const rect=canvasApi.builderFindingPopoverRect({viewport,anchor,width:300,height:520});assert.ok(rect.left>=viewport.left&&rect.top>=viewport.top);assert.ok(rect.left+rect.width<=viewport.left+viewport.width&&rect.top+rect.height<=viewport.top+viewport.height);assert.ok(rect.height>80);}
});

test('global engineering and framing notes stay in review even when they enumerate actual walls',()=>{
  const project=createBuilderProject(),wallIds=getFloor(project,1).walls.map(w=>w.id),findings=[{id:'builder-engineering',title:'Whole building capacity not evaluated',objectIds:wallIds},{id:'builder-framing',title:'Framing assumptions',objectIds:wallIds},{id:'builder-engineering-floor-1',title:'Floor engineering review',objectIds:wallIds},{id:'future-global',scope:'global',severity:'required',title:'Building-wide review',objectIds:wallIds},{id:'context',spatial:false,title:'Global sections',objectIds:wallIds}];
  const before=JSON.stringify(findings);
  assert.deepEqual(canvasApi.builderSpatialTargets(project,{model:{},solids:{parts:[]}},findings),[]);
  assert.equal(JSON.stringify(findings),before);assert.equal(findings.length,5);
});

test('complete modeled bearing context is quiet while partial transfer and required local conflicts remain spatial',()=>{
  let project=applyBuilderCommand(createBuilderProject(),{type:'addWall',level:1,a:[48,60],b:[180,60]});project=applyBuilderCommand(project,{type:'addWall',level:1,a:[48,144],b:[180,144]});
  const [complete,partial]=getFloor(project,1).walls.filter(w=>w.source==='drawn'),exterior=getFloor(project,1).walls[0],built={model:{},solids:{parts:[]},relationships:[{architecturalId:complete.id,contactStatus:'geometric_bearing_line_only'},{architecturalId:partial.id,contactStatus:'partial_or_unmapped_transfer_unresolved'}]};
  const findings=[{id:`bearing-${complete.id}`,title:'Candidate bearing line affects panel bays',objectIds:[complete.id],severity:'unverified'},{id:`bearing-${partial.id}`,title:'Candidate support needs a transfer strategy',objectIds:[partial.id],severity:'unverified'},{id:'local-required',title:'Existing support constraint conflict',objectIds:[exterior.id],severity:'required'}],targets=canvasApi.builderSpatialTargets(project,built,findings);
  assert.deepEqual(targets.map(t=>t.objectId),[partial.id,exterior.id]);assert.equal(targets[1].severity,'required');assert.deepEqual(targets[0].findingIds,[`bearing-${partial.id}`]);
});

test('proposal surfaces have clear exact candidate edges without displacing physical geometry or painting unchanged members',()=>{
  const part=(id,x)=>({id,pieceId:id,application:'wall',floorLevel:1,architecturalId:id,vertices:[[x,0,0],[x+48,0,0],[x+48,0,108],[x,0,108]],triangles:[[0,1,2],[0,2,3]]}),baseline={solids:{parts:[part('changed-wall',0),part('retained-wall',72)]}},candidate={model:{pieces:[]},solids:{parts:[part('changed-wall',6),part('retained-wall',72)]}},before=JSON.stringify({baseline,candidate});
  const items=canvasApi.builderGhostAnnotations(baseline,candidate,{changedIds:['changed-wall'],options:canvasApi.builderInspectionOptions('floor',1)});
  assert.equal(items.length,1);assert.deepEqual(items[0].vertices,candidate.solids.parts[0].vertices);assert.deepEqual(items[0].triangles,candidate.solids.parts[0].triangles);assert.ok(items[0].opacity<=.16);assert.ok(items[0].edgeOpacity>=.7);assert.notEqual(items[0].edgeColor,items[0].color);assert.equal(items[0].proposal,true);assert.equal(items[0].pickable,true);assert.equal(JSON.stringify({baseline,candidate}),before);
});

test('proposed wall labels anchor actual visible candidate geometry and never unchanged baseline edges',()=>{
  const project=createBuilderProject(),wall=getFloor(project,1).walls[0],other=getFloor(project,1).walls[1],part=(id,owner,x,y)=>({id,pieceId:id,application:'beam',architecturalId:owner,floorLevel:1,vertices:[[x,y,90],[x+120,y,90],[x+120,y+6,108],[x,y+6,108]]}),baseline={solids:{parts:[part('beam',wall.id,0,0)]}},candidate={model:{pieces:[]},solids:{parts:[part('beam',wall.id,48,60),part('untouched',other.id,0,144)]}},before=JSON.stringify({project,baseline,candidate});
  const targets=canvasApi.builderProposalTargets(project,baseline,candidate,{changedIds:[wall.id],options:canvasApi.builderInspectionOptions('floor',1)});
  assert.equal(targets.length,1);assert.equal(targets[0].objectId,wall.id);assert.deepEqual(targets[0].point,[108,63,108]);assert.deepEqual(targets[0].partIds,['beam']);assert.deepEqual(targets[0].selection,{kind:'exterior',id:wall.id,level:1});
  assert.deepEqual(canvasApi.builderProposalTargets(project,baseline,null,{changedIds:[wall.id]}),[]);assert.deepEqual(canvasApi.builderProposalTargets(project,baseline,candidate,{changedIds:['absent']}),[]);assert.deepEqual(canvasApi.builderProposalTargets(project,baseline,candidate,{changedIds:[wall.id],options:canvasApi.builderInspectionOptions('floor',2)}),[]);assert.equal(JSON.stringify({project,baseline,candidate}),before);
});

test('small proposed labels remain within the actual usable canvas and clear selected handles and concerns',()=>{
  const viewport={left:16,top:24,width:1040,height:650},anchor=[500,300],obstacles=[{left:460,top:247,width:80,height:28},{left:518,top:253,width:24,height:24}],placement=canvasApi.builderProposalLabelRect({viewport,anchor,obstacles});
  assert.ok(placement.left>=viewport.left&&placement.top>=viewport.top);assert.ok(placement.left+placement.width<=viewport.left+viewport.width&&placement.top+placement.height<=viewport.top+viewport.height);assert.ok(placement.width<=90&&placement.height<=24);
  for(const obstacle of obstacles)assert.ok(placement.left+placement.width<=obstacle.left||placement.left>=obstacle.left+obstacle.width||placement.top+placement.height<=obstacle.top||placement.top>=obstacle.top+obstacle.height);
  for(const corner of [[16,24],[1056,24],[16,674],[1056,674]]){const rect=canvasApi.builderProposalLabelRect({viewport,anchor:corner});assert.ok(rect.left>=16&&rect.top>=24&&rect.left+rect.width<=1056&&rect.top+rect.height<=674);}
});

test('enabled canvas snap always reaches the grid on unmatched axes while retaining real source and panel guides',()=>{
  const project=createBuilderProject(),input=[102.00976185373275,184],before=JSON.stringify(project),result=canvasApi.builderCanvasSnapPoint(project,1,input,{grid:12,tolerance:2});
  assert.deepEqual(result.point,[108,184]);assert.deepEqual(result.guides.find(g=>g.axis==='x'),{axis:'x',value:108,kind:'grid',objectId:null});assert.equal(result.guides.find(g=>g.axis==='y').kind,'panel');assert.equal(result.guides.find(g=>g.axis==='y').value,184);
  const withSource=structuredClone(project);getFloor(withSource,1).columns.push({id:'source-column',point:[101.375,157.25],width:6,depth:6,locked:false});const aligned=canvasApi.builderCanvasSnapPoint(withSource,1,[102.4,157.9],{grid:12,tolerance:2});assert.deepEqual(aligned.point,[101.375,157.25]);assert.ok(aligned.guides.every(g=>g.kind==='alignment'&&g.objectId==='source-column'));
  assert.deepEqual(canvasApi.builderCanvasSnapPoint(project,1,input,{enabled:false}),{point:input,guides:[]});assert.deepEqual(canvasApi.builderCanvasSnapPoint(project,1,input,{altKey:true}),{point:input,guides:[]});assert.equal(JSON.stringify(project),before);assert.deepEqual(getFloor(withSource,1).columns[0].point,[101.375,157.25]);
});

test('new walls, boxes and beams snap onto nearby walls and never start outside the house',async()=>{
  const {starterProject}=await import('./builder-starters.mjs');
  const p=starterProject('family'),at=pt=>canvasApi.builderCanvasSnapPoint(p,1,pt,{grid:12,tolerance:6,wallTolerance:14}).point;
  assert.deepEqual(at([150,-7]),[156,0],'a click just outside the front wall lands on it');
  assert.deepEqual(at([60,-30]),[72,0],'outside a corner lands on the corner');
  assert.deepEqual(at([271,60]),[260,60],'within reach of an inside wall, the wall beats the grid');
  assert.deepEqual(at([255,60]),[260,60],'from either side');
  assert.deepEqual(at([200,200]),[204,204],'away from walls, the grid');
  // With snapping off a point still comes back inside, unrounded.
  assert.deepEqual(canvasApi.builderCanvasSnapPoint(p,1,[150.5,-20],{enabled:false}).point,[150.5,0]);
  // So a wall dragged from just outside the house to just outside the far side is drawn wall to wall.
  const a=at([150,-6]),b=at([150,300]);assert.doesNotThrow(()=>applyBuilderCommand(p,{type:'addWall',level:1,a,b}));
});
