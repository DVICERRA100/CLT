import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {build} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {integratedSupportState} from './support-view-fixtures.mjs';
import {projectedArea,unoccupiedProjectionArea,independentOccupiedRectangles} from './support-view-qa.mjs';
import {createComparisonPreview,comparisonPlanGeometry,comparisonProjectedIntersection,supportPlanSvg} from './comparison-preview.mjs';
import {comparisonCardsMarkup,comparisonCandidateSummary,comparisonReviewDetails,compactBeamBays} from './comparison-ui.mjs';
import {viewerMaterialColor,viewerPartSelected} from './viewer.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../data/panels.json',import.meta.url))).records;
const joints=JSON.parse(fs.readFileSync(new URL('./joints.json',import.meta.url)));

test('pending preview cancellation blocks late evaluation without changing canonical data',async()=>{
 const canonical={state:{length:360},intent:{fixedLength:false},model:{id:'original'},solids:{parts:[]},viewOptions:{roofVisible:false,section:.4},selection:{id:'original-piece'}};
 const before=structuredClone(canonical);let resolve,displayCalls=0,restore;
 const controller=createComparisonPreview({getSnapshot:()=>canonical,setDisplayModel:()=>displayCalls++,restoreDisplay:s=>restore=s,resolveModels:()=>new Promise(done=>resolve=done)});
 const pending=controller.begin({id:'candidate'});controller.invalidate('undo');resolve({model:{id:'candidate'},solids:{parts:[]}});
 assert.equal(await pending,false);assert.equal(displayCalls,0);assert.deepEqual(canonical,before);assert.deepEqual(restore.viewOptions,before.viewOptions);assert.equal(controller.getState().active,false);
});

test('editing or import restores the current canonical model, retaining prior display preferences',async()=>{
 let canonical={state:{length:360},intent:{fixedLength:false},model:{id:'original'},solids:{parts:[]},viewOptions:{roofVisible:false,exploded:true},selection:{id:'wall'}};
 let restored;const controller=createComparisonPreview({getSnapshot:()=>canonical,setDisplayModel:()=>{},restoreDisplay:s=>restored=s});
 assert.equal(await controller.begin({id:'proposal',model:{id:'proposal'},solids:{parts:[]}}),true);
 canonical={...canonical,state:{length:400},model:{id:'imported'},viewOptions:{roofVisible:true,exploded:false}};
 controller.invalidate('import');assert.equal(restored.model.id,'imported');assert.equal(restored.state.length,400);assert.deepEqual(restored.viewOptions,{roofVisible:false,exploded:true});assert.deepEqual(restored.selection,{id:'wall'});
});

test('intent changes reject a stale Apply and successful Apply restores before committing once',async()=>{
 let canonical={state:{length:360},intent:{fixedLength:false},model:{},solids:{parts:[]},viewOptions:{section:false}};
 const events=[];const controller=createComparisonPreview({getSnapshot:()=>canonical,setDisplayModel:()=>events.push('preview'),restoreDisplay:()=>events.push('restore'),onApply:()=>events.push('apply')});
 const candidate={id:'one',model:{},solids:{parts:[]}};await controller.begin(candidate);
 canonical.intent={fixedLength:true};assert.equal(await controller.apply(),false);assert.deepEqual(events,['preview','restore']);
 await controller.begin(candidate);await controller.apply();assert.deepEqual(events,['preview','restore','preview','restore','apply']);
});

test('support diagrams preserve occupied recess polygons, actual roof footprints, balcony and reserved space in both orientations',()=>{
 for(const ridge of ['length','width']){
  const state=integratedSupportState({roof:'hip',ridge,recessShape:'both'}),model=build(state,catalog,joints),solids=buildSolids(model),before=JSON.stringify({state,model,solids});
  const plan=comparisonPlanGeometry({state,model,solids,supportedFloor:'roof'}),occupied=independentOccupiedRectangles(state,4.125);
  assert.equal(plan.ownerFloorNumber,3);assert.equal(plan.keepOpen.length,1);assert.equal(plan.balconies.length,2);assert.equal(plan.roofFaces.length,4);
  assert.ok(plan.walls.length>4,'Return walls must survive into actual plan.');
  const parts=solids.parts.filter(p=>p.supportedFloor==='roof');assert.equal(plan.members.length,parts.length);
  for(const member of plan.members){const original=parts.find(p=>(p.pieceId??p.id)===member.id);assert.ok(original);assert.ok(Math.abs(projectedArea(member.polygon)-projectedArea(original.footprintPolygon??member.polygon))<1e-6);assert.ok(unoccupiedProjectionArea(original,occupied)<1e-6);}
  const svg=supportPlanSvg({plan});assert.ok(svg.includes('data-owner-floor="3"'));assert.ok(svg.includes('data-zone-id="top-open-zone"'));assert.ok(svg.includes('data-balcony-id='));assert.ok(svg.includes('data-face-id='));
  assert.equal(JSON.stringify({state,model,solids}),before);
 }
});

test('combined cards show final tradeoffs before Apply while exact data stays in disclosure',()=>{
 const state=integratedSupportState(),baseline={state:{...state,supportLayout:{...state.supportLayout,assemblies:[]}},quantities:{stockCount:20,glulamVolumeIn3:0,genericTimberVolumeIn3:0,bearingWallCltVolumeIn3:0}};
 const raw={id:'internal-pattern-id',state,quantities:{stockCount:18,volumeUtilization:.74325,glulamVolumeIn3:1728.123,genericTimberVolumeIn3:864.789,bearingWallCltVolumeIn3:0},replacementScope:{supportedFloor:'roof',description:'Changes dimensions and all support assemblies together.'},structural:{status:'NOT_EVALUATED'}};
 const summary=comparisonCandidateSummary(raw,{kind:'combined',baseline});assert.equal(summary.facts[0].value,'-2 (18 total)');assert.ok(summary.materialChange.includes('+1.5 ft³ timber'));
 const html=comparisonCardsMarkup({kind:'combined',candidates:[raw],baseline});const primary=html.split('<details')[0];
 assert.ok(primary.includes('Use this house layout'));assert.ok(primary.includes('Engineering review needed'));assert.ok(primary.includes('data-layout-preview="0"'));assert.ok(primary.includes('data-combined-apply="0"'));assert.ok(!primary.includes('NOT_EVALUATED'));assert.ok(!primary.includes('internal-pattern-id'));assert.ok(html.includes('1728.123'));assert.ok(html.includes('NOT_EVALUATED'));
 const refine=comparisonCardsMarkup({kind:'combined',actionRole:'support',candidates:[raw],baseline});assert.ok(refine.includes('data-support-apply="0"'));assert.equal(compactBeamBays([96,96,96]),'3 equal bays at 96 in');
 const ordinary=html.split('<details class="comparison-technical-details">')[0];assert.ok(!ordinary.includes('NOT_EVALUATED'));assert.ok(!ordinary.includes('demandedCltVolumeIn3'));assert.ok(!ordinary.includes('Structural approval'));assert.ok(!ordinary.includes('aligned lower-story chain'));assert.ok(ordinary.includes('Replaces all existing support walls, beams and posts under the roof and every upper floor'));assert.equal(comparisonReviewDetails(raw,{kind:'combined'}).needs.length,4);
});

test('candidate assembly highlights do not collide with ordinary part IDs',()=>{
 const part={id:'wall-piece',application:'beam',material:'glulam',supportAssemblyId:'beam-one'};
 assert.equal(viewerPartSelected(part,null,null,['beam-one']),true);assert.equal(viewerPartSelected({id:'beam-one',application:'wall'},null,null,['beam-one']),false);
 assert.equal(viewerMaterialColor(part,{highlightedSupportAssemblyIds:['beam-one']}),0xe5a571);
});

test('proposal SVG retains a concave outline and direction clipping uses the real occupied cell',()=>{
 const outline=[[0,0],[300,0],[300,96],[120,96],[120,216],[0,216]],plan={target:'roof',ownerFloorNumber:1,length:300,width:216,occupied:[{id:'actual-L',polygon:outline}],walls:[],members:[],keepOpen:[],balconies:[],roofFaces:[],panelDirection:'length'};
 const before=JSON.stringify(plan),svg=supportPlanSvg({plan});assert.ok(svg.includes('points="0,0 300,0 300,96 120,96 120,216 0,216"'));assert.ok(!svg.includes('points="0,0 300,0 300,216 0,216"'));assert.equal(JSON.stringify(plan),before);
 const cell=[[0,0],[200,0],[200,100],[0,40]],large=[[0,0],[240,0],[240,200],[0,200]],clipped=comparisonProjectedIntersection(large,cell);
 assert.ok(Math.abs(projectedArea(clipped)-14000)<1e-8);assert.ok(projectedArea(clipped)<200*100);
});
