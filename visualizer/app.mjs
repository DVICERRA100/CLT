import {defaults, validate, build, saveState, loadState, csv} from './model.mjs';
import {buildSolids} from './solid.mjs';
import {createViewer} from './viewer.mjs';
import {materialQuantities} from './materials.mjs';
import {createSupportContext} from './support-context.mjs';
import {createGuidedWorkflow} from './workflow-ui.mjs';
import {effectiveFootprint,effectiveEnclosure,footprintEdges,enclosureEdges,footprintAreaIn2,resizeFootprint,pushEnclosureWall,setEnclosureWallLength,setEnclosureWallPosition,addFootprintStep,footprintPreset} from './footprint.mjs';
import {createExteriorEditor} from './exterior-editor.mjs';
import {parseArchitectural,formatArchitecturalInput,formatArchitectural,parseInches,architecturalInputHint} from './units.mjs';

const $ = id => document.getElementById(id);
const clone = value => JSON.parse(JSON.stringify(value));
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const message = value => typeof value === 'string' ? value : value?.message || JSON.stringify(value);
const number = (n, digits=2) => Number.isFinite(n) ? Number(n.toFixed(digits)).toLocaleString('en-US',{maximumFractionDigits:digits}) : '—';
const plain = (n,digits=5) => Number(n.toFixed(digits)).toString();
const sourcePaths = {manual:'/sources/20251008_Sterling-Design-Manual_web.pdf',spec:'/sources/20250725_SterlingSpecGuide2025-1.pdf',esr:'/sources/ESR-5053.pdf',woodworks_connections:'/sources/woodworks-connections.pdf'};
function normalizedState(value){const next=clone(value);if(next.recess===undefined||next.recess===null||(typeof next.recess==='object'&&!Array.isArray(next.recess)&&Object.keys(next.recess).length===0))next.recess={front:null,back:null};return next;}
let state=normalizedState(defaults),model=null,solids=null,viewer=null,catalog=[],joints=null;
let units='feet',selectedId=null,selectedSupportKind=null,mode='orbit',planVisible=false,takeoffDirty=true,floorMode='all',floorLevel=null;
let efficiencyResult=null,efficiencySnapshot=null,efficiencyToken=0,efficiencyRestoreInspector=false;
let supportFloor=2,supportAssemblyId=null,supportZoneId=null,supportEditorKey='',supportZoneEditorKey='';
let supportCandidates=[],supportSnapshot=null,supportToken=0,supportRestoreInspector=false;
let editSession=null,viewerEdit=null,viewerEditTimer,noticeTimer,lastPitch=6;
let viewerPointerActive=false,viewerPointerBase=null;
const errors=new Map(),drafts=new Map(),undoStack=[],redoStack=[],undoMetadata=[],redoMetadata=[],undoRebases=[],redoRebases=[];
let guided=null,lastCommittedMetadata=null,candidateDisplayActive=false,viewerMetadataBase=null;
let exteriorEditor=null,selectedExteriorSegmentId=null,exteriorEditing=false,wallGesture=null,planExteriorHits=[];
let pendingExteriorState=null,pendingExteriorError=null;
// The physical producer uses the edited outline for walls, floors and roofs.
const footprintEditingReady=true;
const planCamera={scale:1,ox:90,oy:100,ready:false};
let planDrag=null,drawMode=false,planPreview=null,planHandles=[],planVisiblePieces=[],planSupportHits=[];

function unitLabel(){return units==='feet'?'ft + in':units==='metric'?'mm':'in';}
function isSmallField(field){return ['kerf','splineThickness','splinePanelGap'].includes(field)||/^support(?:Beam(?:Width|Depth)|Post(?:Width|Depth)\d+)$/.test(field||'');}
function isLoadField(field){return ['supportLiveLoad','supportDeadLoad','supportSnowLoad'].includes(field);}
function smallDimension(value){return Number.isFinite(value)?`${number(value,4)} in`:'Unknown';}
function axisLabel(axis){return ({vertical:'Vertical',down_slope:'Down the roof slope',eave_to_ridge:'Down the roof slope',length:'Along building length',width:'Along building width',across_ridge:'Across the roof reference axis'})[axis]||axis.replaceAll('_',' ');}
function formatInput(value,field){
  if(value===null||value===undefined)return '';
  if(field==='pitch'||isSmallField(field)||isLoadField(field))return plain(value);
  if(units==='metric')return plain(value*25.4,4);
  if(units==='feet'){
    // Geometry can leave a few binary floating-point digits on an edited wall.
    // Only simplify that display noise; the canonical inches stay untouched.
    if(field==='exteriorWallLength'||field==='exteriorWallPosition'){
      const readable=Number(value.toFixed(9));
      if(Math.abs(value-readable)<=Number.EPSILON*Math.max(1,Math.abs(value))*8)value=readable;
    }
    return formatArchitecturalInput(value);
  }
  return plain(value);
}
function dimension(value){
  if(!Number.isFinite(value))return 'Unknown';
  if(units==='metric')return `${number(value*25.4,1)} mm`;
  if(units==='feet')return formatArchitectural(value,{precision:3});
  return `${number(value,3)} in`;
}
function area(ft2){return Number.isFinite(ft2)?`${number(units==='metric'?ft2*.09290304:ft2,2)} ${units==='metric'?'m²':'ft²'}`:'Unknown';}
function volume(in3){return Number.isFinite(in3)?`${number(units==='metric'?in3*.000016387064:in3/1728,3)} ${units==='metric'?'m³':'ft³'}`:'Unknown';}
function fraction(text){
  const raw=text.trim();
  if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))return Number(raw);
  const mixed=raw.match(/^([+-]?)(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if(mixed&&Number(mixed[4])>0)return (mixed[1]==='-'?-1:1)*(Number(mixed[2]||0)+Number(mixed[3])/Number(mixed[4]));
  throw Error('Enter a number or a fraction.');
}
function parseInput(text,field){
  const raw=text.trim().replace(/[′’]/g,"'").replace(/[″“”]/g,'"');
  if(['splineThickness','supportHeadroom'].includes(field)&&!raw||isLoadField(field)&&!raw)return null;
  if(!raw)throw Error('Enter a value.');
  if(field==='pitch'||isLoadField(field))return fraction(raw.replace(/\s*psf$/i,''));
  if(isSmallField(field))return parseInches(raw);
  if(units==='metric')return fraction(raw.replace(/\s*mm$/i,''))/25.4;
  if(units==='inches')return fraction(raw.replace(/\s*(?:in|inches|\")$/i,''));
  return parseArchitectural(raw,{bareUnit:'feet'});
}
function recessField(key){const match=key.match(/^recess(Front|Back)(Depth|Start|Width)$/);return match?{end:match[1].toLowerCase(),field:match[2].toLowerCase()}:null;}
function selectedExteriorEdge(s=state){return enclosureEdges(s).find(edge=>edge.id===selectedExteriorSegmentId);}
function readField(s,key){if(key==='layoutLength')return s.length;if(key==='layoutWidth')return s.width;if(key==='exteriorWallLength')return selectedExteriorEdge(s)?.length;if(key==='exteriorWallPosition')return selectedExteriorEdge(s)?.position;if(key.startsWith('support'))return readSupportField(s,key);const field=recessField(key);if(field){const spec=s.recess?.[field.end];return field.field==='depth'?spec?.depth:spec?.segment?.[field.field];}return key.startsWith('storyHeight')?s.storyHeights[Number(key.slice(11))]:s[key];}
function writeField(s,key,value){if(key==='layoutLength')key='length';if(key==='layoutWidth')key='width';if(key==='length'||key==='width'){Object.assign(s,resizeFootprint(s,{[key]:value}));return;}if(key==='exteriorWallLength'||key==='exteriorWallPosition'){if(!selectedExteriorEdge(s))throw Error('Select an exterior wall in Plan or the wall list first.');Object.assign(s,key==='exteriorWallLength'?setEnclosureWallLength(s,selectedExteriorSegmentId,value):setEnclosureWallPosition(s,selectedExteriorSegmentId,value));return;}if(key.startsWith('support')){writeSupportField(s,key,value);return;}const field=recessField(key);if(field){const spec=s.recess?.[field.end];if(!spec)throw Error('Turn on the inset end wall before changing its dimensions.');if(field.field==='depth')spec.depth=value;else spec.segment[field.field]=value;}else if(key.startsWith('storyHeight'))s.storyHeights[Number(key.slice(11))]=value;else s[key]=value;}
function boundCheck(key,n){
  if(key==='layoutLength')key='length';if(key==='layoutWidth')key='width';
  const range=key.startsWith('storyHeight')?[24,300]:({length:[48,1200],width:[48,1200],eaveOverhang:[0,48],rakeOverhang:[0,48],kerf:[0,1],splineThickness:[Number.EPSILON,.75],splinePanelGap:[0,.25],pitch:[1,18]})[key];
  if(n===null&&(['splineThickness','supportHeadroom'].includes(key)||isLoadField(key)))return;
  if(!Number.isFinite(n))throw Error('Enter a finite number.');
  if(key==='exteriorWallLength'&&n<=0)throw Error('Use a positive wall length.');
  if(key.startsWith('support')){const zeroAllowed=/^support(?:Position|Start|PostAt\d+|ZoneX|ZoneY|LiveLoad|DeadLoad|SnowLoad)$/.test(key);if(n<0||(!zeroAllowed&&n===0))throw Error(zeroAllowed?'Use zero or a positive value.':'Use a positive value.');}
  const recess=recessField(key);if(recess&&((recess.field==='start'&&n<0)||(recess.field!=='start'&&n<=0)))throw Error(recess.field==='start'?'Use zero or a positive distance from the starting side.':'Use a positive dimension.');
  const format=isSmallField(key)?smallDimension:dimension;
  if(range&&(n<range[0]||n>range[1]))throw Error(key==='pitch'?'Use 1–18 rise per 12 run.':key==='splineThickness'?`Use a thickness above 0 and no more than ${smallDimension(.75)}.`:`Use ${format(range[0])}–${format(range[1])}.`);
}
function setFieldError(key,text){
  if(text)errors.set(key,text);else errors.delete(key);
  const input=$(key),error=$(key+'Error');
  input?.setAttribute('aria-invalid',text?'true':'false');
  if(error){error.hidden=!text;error.textContent=text?friendlyPlacementError(text):'';}
  updateAvailability();
}
function friendlyPlacementError(value){
  const text=value?.message||String(value),assembly=state.supportLayout.assemblies.find(a=>text.startsWith(`Support ${a.id}:`));
  if(assembly)return text.replace(`Support ${assembly.id}:`,`Support ${ordinarySelectionName(assembly.id).toLowerCase()} below ${assembly.supportedFloor==='roof'?'the roof':`Floor ${assembly.supportedFloor}`}:`);
  const zone=state.supportLayout.keepOpenZones.find(z=>text.startsWith(`Zone ${z.id}:`));
  return zone?text.replace(`Zone ${zone.id}:`,`${ordinarySelectionName(zone.id)}:`):text;
}
function applyExteriorState(next,{wallMove,...options}={}){const frame={...planCamera};let coordinateRebase=[0,0];try{if(wallMove){const old=enclosureEdges(state).find(e=>e.id===wallMove.id),edge=enclosureEdges(next).find(e=>e.id===wallMove.id),index=old.perpendicularAxis==='x'?0:1,shift=old.position+wallMove.offset*old.inwardNormal[index]-edge.position;coordinateRebase=index===0?[shift,0]:[0,shift];planCamera.ox+=coordinateRebase[0]*planCamera.scale;planCamera.oy+=coordinateRebase[1]*planCamera.scale;}createModels(next);viewer?.compensateCoordinateRebase?.(coordinateRebase);const applied=applyState(next,{...options,coordinateRebase});pendingExteriorState=null;pendingExteriorError=null;exteriorEditor?.render();return applied;}catch(error){Object.assign(planCamera,frame);pendingExteriorState=clone(next);pendingExteriorError=error;exteriorEditor?.render();throw Error(friendlyPlacementError(error));}}
function stageExteriorOperation(operation,options={}){try{return applyExteriorState(operation(),options);}catch(error){if(error.proposedState){pendingExteriorState=clone(error.proposedState);pendingExteriorError=error;exteriorEditor?.render();}throw Error(friendlyPlacementError(error));}}
function applyPendingExteriorWithoutSupports(){
  if(!pendingExteriorState)return;const next=clone(pendingExteriorState),previous=clone(editSession?.base||state),meta=editSession?.metadataBase||guided?.metadata;
  next.supportLayout.assemblies=[];const result=createModels(next);clearDrafts();pendingExteriorState=null;pendingExteriorError=null;adopt(next,result);addHistory(previous,meta);viewer?.fit();fitPlan();notice('The pending outline was applied and every interior support wall, beam and post was removed. Reserved areas and loads retained. Undo restores both changes.');
}
function removeSupportsForShape(){
  finishViewerEdit();const previous=clone(editSession?.base||state),metadataBefore=editSession?.metadataBase||guided?.metadata,next=clone(state);
  // This explicit recovery action removes supports in the proposed copy before
  // strict outline resizing checks their positions. The saved house is retained
  // until the complete new outline and its reserved areas validate below.
  next.supportLayout.assemblies=[];
  for(const [key,raw] of drafts){if(key.startsWith('support'))continue;const value=parseInput(raw,key);boundCheck(key,value);writeField(next,key,value);}
  const result=createModels(next);
  clearDrafts();adopt(next,result);addHistory(previous,metadataBefore);viewer?.fit();fitPlan();notice('Interior support walls, beams and posts removed. Keep-open areas and loads retained. Find house layouts to propose supports for this shape.');
}
function clearDrafts(){
  drafts.clear();errors.clear();editSession=null;
  document.querySelectorAll('[data-field]').forEach(input=>{input.setAttribute('aria-invalid','false');const error=$(input.id+'Error');if(error){error.hidden=true;error.textContent='';}});
}
function createModels(next){
  if(next.footprint&&!footprintEditingReady)throw Error('Exterior outline editing is being initialized. The existing house is retained.');
  validate(next);
  const nextModel=build(next,catalog,joints),nextSolids=buildSolids(nextModel);
  const physical=new Map(nextSolids.parts.filter(p=>p.material!=='plywood').map(p=>[p.pieceId||p.id,p]));
  nextModel.pieces.forEach(piece=>{const part=physical.get(piece.id);piece.physicalVolumeIn3=part?.volumeIn3??null;piece.removedVolumeIn3=part?.removedVolumeIn3??null;});
  nextModel.totals.physicalCltVolumeIn3=nextSolids.totals.cltVolumeIn3;
  nextModel.totals.removedVolumeIn3=nextSolids.totals.removedVolumeIn3;
  nextModel.geometry={units:'cubic_inches',totals:clone(nextSolids.totals),warnings:clone(nextSolids.warnings||[])};
  nextModel.materials=materialQuantities(nextModel,nextSolids);
  return {model:nextModel,solids:nextSolids};
}
function adopt(next,result){
  if(efficiencySnapshot&&!equal(next,efficiencySnapshot))invalidateEfficiency('The design changed. Run the comparison again before applying an option.');
  if(supportSnapshot&&!equal(next,supportSnapshot))invalidateSupports('The design changed. Compare again before applying a support option.');
  state=clone(next);model=result.model;solids=result.solids;
  pendingExteriorState=null;pendingExteriorError=null;
  exteriorEditor?.clearError();
  if(selectedExteriorSegmentId&&!enclosureEdges(state).some(edge=>edge.id===selectedExteriorSegmentId))selectedExteriorSegmentId=null;
  clampFloorView();
  if(selectedSupportKind==='assembly'&&!state.supportLayout?.assemblies.some(a=>a.id===selectedId)||selectedSupportKind==='zone'&&!state.supportLayout?.keepOpenZones.some(z=>z.id===selectedId)){selectedId=null;selectedSupportKind=null;}
  if(selectedId&&!model.pieces.some(p=>p.id===selectedId)&&!solids.parts.some(p=>p.id===selectedId)&&!(solids.outlines||[]).some(p=>p.id===selectedId)&&!state.supportLayout?.assemblies.some(a=>a.id===selectedId)&&!state.supportLayout?.keepOpenZones.some(z=>z.id===selectedId))selectedId=null;
  viewer?.setModel(model,solids);applyViewerOptions();fillFields();renderModelInfo();renderSelection();renderPlan();
  takeoffDirty=true;if($('takeoff').open)renderTakeoff();guided?.onPhysicalChanged();
  $('loading').hidden=true;$('error').hidden=true;updateAvailability();
  $('recessActionError').hidden=true;$('recessActionError').textContent='';
}
function addHistory(previous,metadataBefore=lastCommittedMetadata,coordinateRebase=[0,0]){
  const currentMetadata=guided?.metadata||null;
  if(!equal(previous,state)||!equal(metadataBefore,currentMetadata)){
    undoStack.push(clone(previous));undoMetadata.push(metadataBefore?clone(metadataBefore):null);undoRebases.push([...coordinateRebase]);
    if(undoStack.length>60){undoStack.shift();undoMetadata.shift();undoRebases.shift();}redoStack.length=0;redoMetadata.length=0;redoRebases.length=0;guided?.onCommitted();
  }
  lastCommittedMetadata=currentMetadata?clone(currentMetadata):null;guided?.saveDraft();updateAvailability();
}
function applyState(next,{history=true,fit=false,metaBefore=guided?.metadata,projectMetadata=null,coordinateRebase=[0,0]}={}){
  next=normalizedState(next);
  const result=createModels(next),previous=clone(state);
  clearDrafts();if(projectMetadata)guided?.restoreMetadata(projectMetadata);adopt(next,result);if(history)addHistory(previous,metaBefore,coordinateRebase);else lastCommittedMetadata=guided?.metadata||null;if(fit){viewer?.fit();fitPlan();}
  return clone(state);
}

function finishEdit(){
  if(!editSession)return !errors.size;
  if(errors.has(editSession.key))return false;
  const session=editSession;drafts.delete(session.key);editSession=null;addHistory(session.base,session.metadataBase,session.coordinateRebase||[0,0]);fillFields();return true;
}
function finishViewerEdit(){
  clearTimeout(viewerEditTimer);
  if(viewerEdit){addHistory(viewerEdit,viewerMetadataBase);viewerEdit=null;viewerMetadataBase=null;}
}
function onNumericFocus(input){finishViewerEdit();if(editSession&&editSession.key!==input.id)finishEdit();guided?.returnPreview('edit');editSession={key:input.id,base:clone(state),metadataBase:guided?.metadata,planCamera:{...planCamera},coordinateRebase:[0,0]};}
function onNumericInput(input){
  if(!editSession||editSession.key!==input.id)onNumericFocus(input);
  drafts.set(input.id,input.value);
  let proposed;
  try{
    const value=parseInput(input.value,input.id);boundCheck(input.id,value);
    const wallField=['exteriorWallLength','exteriorWallPosition'].includes(input.id),next=clone(wallField?editSession.base:state);writeField(next,input.id,value);proposed=next;
    const result=createModels(next);if(input.id==='exteriorWallPosition'){const old=selectedExteriorEdge(editSession.base),edge=selectedExteriorEdge(next),index=old.perpendicularAxis==='x'?0:1,shift=value-edge.position;const delta=index===0?[shift,0]:[0,shift];viewer?.compensateCoordinateRebase?.(delta.map((v,i)=>v-editSession.coordinateRebase[i]));editSession.coordinateRebase=delta;planCamera.ox=editSession.planCamera.ox+delta[0]*planCamera.scale;planCamera.oy=editSession.planCamera.oy+delta[1]*planCamera.scale;}else if(input.id==='exteriorWallLength'){const old=selectedExteriorEdge(editSession.base),edge=selectedExteriorEdge(next);const delta=old.start.map((v,i)=>v-edge.start[i]);viewer?.compensateCoordinateRebase?.(delta.map((v,i)=>v-editSession.coordinateRebase[i]));editSession.coordinateRebase=delta;planCamera.ox=editSession.planCamera.ox+delta[0]*planCamera.scale;planCamera.oy=editSession.planCamera.oy+delta[1]*planCamera.scale;}setFieldError(input.id,null);adopt(next,result);
  }catch(error){const pending=proposed||error.proposedState;if(pending&&['length','width','layoutLength','layoutWidth','exteriorWallLength','exteriorWallPosition'].includes(input.id)){pendingExteriorState=clone(pending);pendingExteriorError=error;exteriorEditor?.render();}setFieldError(input.id,error.message);$('announcement').textContent=`${input.closest('label')?.childNodes[0]?.textContent||input.id}: ${friendlyPlacementError(error)}`;}
}
function wireNumeric(input){
  input.addEventListener('focus',()=>onNumericFocus(input));
  input.addEventListener('input',()=>onNumericInput(input));
  input.addEventListener('blur',()=>{if(editSession?.key===input.id)finishEdit();});
  input.addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();if(finishEdit())input.blur();}
    if(event.key==='Escape'){
      event.preventDefault();event.stopPropagation();
      if(editSession?.key===input.id){const old=editSession.base;if(editSession.planCamera)Object.assign(planCamera,editSession.planCamera);viewer?.compensateCoordinateRebase?.((editSession.coordinateRebase||[0,0]).map(v=>-v));clearDrafts();adopt(old,createModels(old));input.value=formatInput(readField(state,input.id),input.id);$('announcement').textContent='Edit restored.';}
    }
  });
}
function rebuildStoryFields(){
  $('storyFields').innerHTML=state.storyHeights.map((_,i)=>`<label for="storyHeight${i}">Floor ${i+1} wall height <span class="unit-marker">${unitLabel()}</span><input id="storyHeight${i}" data-field="storyHeight${i}" type="text" inputmode="text" autocomplete="off" aria-describedby="storyHeight${i}Error buildingUnitHint"><span id="storyHeight${i}Error" class="field-error" hidden></span></label>`).join('');
  $('storyFields').querySelectorAll('input').forEach(wireNumeric);
}
function fillFields(){
  if($('storyFields').children.length!==state.storyHeights.length)rebuildStoryFields();
  document.querySelectorAll('[data-field]').forEach(input=>{if(!drafts.has(input.id))input.value=formatInput(readField(state,input.id),input.id);});
  document.querySelectorAll('.unit-marker').forEach(el=>{const key=el.closest('label')?.querySelector('[data-field]')?.id;el.textContent=isSmallField(key)?'in':unitLabel();});
  document.querySelectorAll('[data-field]').forEach(input=>input.inputMode=isSmallField(input.id)||input.id==='pitch'||units!=='feet'?'decimal':'text');
  $('buildingUnitHint').textContent=units==='feet'?'Bare numbers mean feet. Try 30′ 6″, 30 ft 6 in, 30.5 ft, or 366 in. Fractions are accepted.':units==='metric'?'Enter building dimensions in millimeters.':'Enter building dimensions in inches.';
  for(const key of ['roof','ridge','wallPly','roofPly','floorPly','floorAxis','joint'])$(key).value=state[key];
  document.querySelectorAll('.ply-select option').forEach(option=>{const p=catalog.find(c=>c.layup===option.value);if(p)option.textContent=`${p.plies}-ply · ${smallDimension(p.thickness_in)}`;});
  $('stories').value=state.storyHeights.length;
  $('pitch').disabled=state.roof==='flat';$('ridge').disabled=state.roof==='flat'&&!Object.values(state.recess||{}).some(Boolean);
  $('ridgeLabel').textContent=state.roof==='flat'?'End-wall reference direction':state.roof==='shed'?'High-edge direction':state.roof==='hip'?'End-overhang direction':'Roof ridge direction';
  $('roofNote').textContent=state.roof==='flat'?'Shown level. Have a designer set drainage slope, waterproofing and supports.':state.roof==='hip'?'Four slopes meet over the building. The ridge follows the longer side; the selected direction sets the end overhang. Hip joints and supports still need engineering review.':state.roof==='shed'?'One slope rises across the building, perpendicular to the high edge. Supports still need engineering review.':'Two slopes meet at the ridge. Supports and joints still need engineering review.';
  $('floorPly').disabled=state.storyHeights.length===1;$('floorAxis').disabled=state.storyHeights.length===1;
  $('floorControls').hidden=state.storyHeights.length===1;
  $('floorNote').textContent=`${state.storyHeights.length} occupied ${state.storyHeights.length===1?'floor':'floors'}; ${state.storyHeights.length-1} CLT ${state.storyHeights.length===2?'slab':'slabs'} between floors. Ground-floor slab and foundations are excluded.`;
  fillFloorView();
  fillRecessFields();
  fillSupportFields();
  $('splineField').hidden=state.joint!=='recessed_spline';
  $('splineThickness').placeholder='Unknown (in)';
  $('splineHelp').textContent=state.splineThickness===null?'Thickness is unknown. The strip is shown as an outline; plywood volume and sheet count are not calculated. Enter a thickness to study a solid strip.':`${state.splineThickness===.75?'3/4 in':smallDimension(state.splineThickness)} is a starting thickness for the model. Confirm the plywood product, grade and actual thickness before finalizing this joint.`;
  document.querySelectorAll('#snap option').forEach(option=>option.textContent=dimension(Number(option.value)));
  document.querySelectorAll('#efficiencyDelta option').forEach(option=>option.textContent=`±${dimension(Number(option.value))}`);
  exteriorEditor?.render();
}
function supportLayout(s=state){return s.supportLayout||{assemblies:[],keepOpenZones:[],manualTargetBayIn:96,loads:{livePsf:null,superimposedDeadPsf:null,snowPsf:null}};}
function supportOwnerStory(target=supportFloor,s=state){return target==='roof'?s.storyHeights.length:target-1;}
function supportTargetLabel(target=supportFloor){return target==='roof'?'Roof':`Floor ${target} slab`;}
function supportUnderLabel(target=supportFloor){return target==='roof'?'the roof':`Floor ${target}`;}
function assemblyTargetMatches(item,target=supportFloor){return item.supportedFloor===target||(target==='roof'&&item.targetKind==='roof');}
function supportAssembly(s=state){return supportLayout(s).assemblies.find(a=>a.id===supportAssemblyId);}
function supportZone(s=state){return supportLayout(s).keepOpenZones.find(z=>z.id===supportZoneId);}
function readSupportField(s,key){
  const layout=supportLayout(s),assembly=supportAssembly(s),zone=supportZone(s);
  if(key==='supportTarget')return layout.manualTargetBayIn;
  if(key==='supportLiveLoad')return layout.loads.livePsf;
  if(key==='supportDeadLoad')return layout.loads.superimposedDeadPsf;
  if(key==='supportSnowLoad')return layout.loads.snowPsf;
  const fields={supportPosition:'position',supportStart:'start',supportEnd:'end'};
  if(fields[key])return assembly?.[fields[key]];
  if(key==='supportBeamWidth'||key==='supportBeamDepth')return assembly?.beam?.[key==='supportBeamWidth'?'width':'depth'];
  const post=key.match(/^supportPost(At|Width|Depth)(\d+)$/);
  if(post)return assembly?.columns?.[Number(post[2])]?.[post[1].toLowerCase()];
  const zones={supportZoneX:'x',supportZoneY:'y',supportZoneWidth:'width',supportZoneDepth:'depth',supportHeadroom:'minHeadroomIn'};
  if(zones[key])return zone?.[zones[key]];
  throw Error('Unknown support dimension.');
}
function writeSupportField(s,key,value){
  const layout=supportLayout(s),assembly=supportAssembly(s),zone=supportZone(s);
  if(!s.supportLayout)s.supportLayout=clone(layout);
  if(key==='supportTarget'){s.supportLayout.manualTargetBayIn=value;return;}
  if(isLoadField(key)){s.supportLayout.loads[({supportLiveLoad:'livePsf',supportDeadLoad:'superimposedDeadPsf',supportSnowLoad:'snowPsf'})[key]]=value;return;}
  const fields={supportPosition:'position',supportStart:'start',supportEnd:'end'};
  if(fields[key]&&assembly){assembly[fields[key]]=value;return;}
  if(['supportBeamWidth','supportBeamDepth'].includes(key)&&assembly?.beam){assembly.beam[key==='supportBeamWidth'?'width':'depth']=value;return;}
  const post=key.match(/^supportPost(At|Width|Depth)(\d+)$/);
  if(post&&assembly?.columns?.[Number(post[2])]){assembly.columns[Number(post[2])][post[1].toLowerCase()]=value;return;}
  const zones={supportZoneX:'x',supportZoneY:'y',supportZoneWidth:'width',supportZoneDepth:'depth',supportHeadroom:'minHeadroomIn'};
  if(zones[key]&&zone){zone[zones[key]]=value;return;}
  throw Error('Select the support or keep-open rectangle before editing it.');
}
function supportInput(id,label,{optional=false}={}){return `<label for="${id}">${escapeHtml(label)} <span class="unit-marker">${isSmallField(id)?'in':unitLabel()}</span><input id="${id}" data-field="${id}" type="text" autocomplete="off" inputmode="${!isSmallField(id)&&units==='feet'?'text':'decimal'}"${optional?' placeholder="Unknown"':''} aria-describedby="${id}Error ${isSmallField(id)?'supportAssumptionNote':'buildingUnitHint'}"><span id="${id}Error" class="field-error" hidden></span></label>`;}
function supportMaterials(value,id,label){return `<label for="${id}">${escapeHtml(label)} <select id="${id}" data-support-material${id.startsWith('supportPostMaterial')?` data-post-index="${id.slice(19)}"`:''}><option value="glulam"${value==='glulam'?' selected':''}>Glulam · concept section</option><option value="generic_timber"${value==='generic_timber'?' selected':''}>Generic timber · concept section</option></select></label>`;}
function syncSupportInputs(container){container.querySelectorAll('[data-field]').forEach(input=>{if(!drafts.has(input.id))input.value=formatInput(readField(state,input.id),input.id);input.inputMode=isSmallField(input.id)||isLoadField(input.id)||units!=='feet'?'decimal':'text';});container.querySelectorAll('.unit-marker').forEach(el=>{const id=el.closest('label')?.querySelector('[data-field]')?.id;el.textContent=isSmallField(id)?'in':unitLabel();});}
function fillSupportFields(){
  const count=state.storyHeights.length,layout=supportLayout();
  supportFloor=supportFloor==='roof'||count===1?'roof':Math.max(2,Math.min(count,Number.isInteger(supportFloor)?supportFloor:2));
  if(!layout.assemblies.some(a=>a.id===supportAssemblyId&&a.supportedFloor===supportFloor))supportAssemblyId=null;
  if(!layout.keepOpenZones.some(z=>z.id===supportZoneId&&z.story===supportOwnerStory()))supportZoneId=null;
  $('supportSingleStory').hidden=count>1;$('supportControls').hidden=false;
  $('supportSummary').textContent=layout.assemblies.length?`${layout.assemblies.length} ${layout.assemblies.length===1?'assembly':'assemblies'}`:'None';
  $('supportFloor').innerHTML=Array.from({length:Math.max(0,count-1)},(_,i)=>`<option value="${i+2}">Floor ${i+2} slab</option>`).join('')+'<option value="roof">Roof</option>';$('supportFloor').value=String(supportFloor);
  $('supportFloorNote').textContent=`Supports under ${supportUnderLabel()} stand in occupied Floor ${supportOwnerStory()}. Whole building and Through views show members with their occupied story; Only this slab hides support members. Plan annotations show actual generated footprints.`;
  const assemblies=layout.assemblies.filter(a=>assemblyTargetMatches(a)),zones=layout.keepOpenZones.filter(z=>z.story===supportOwnerStory());
  $('supportAssemblyList').innerHTML=assemblies.length?assemblies.map(a=>`<div class="support-list-row"><button data-support-select="${escapeHtml(a.id)}" aria-pressed="${a.id===supportAssemblyId}">${escapeHtml(ordinarySelectionName(a.id))} · ${a.supportedFloor==='roof'?'Roof':`Floor ${a.supportedFloor}`}</button><button data-support-delete="${escapeHtml(a.id)}" aria-label="Delete ${escapeHtml(a.id)}">×</button></div>`).join(''):`<p class="group-note support-empty">No interior assemblies under ${escapeHtml(supportUnderLabel())}. Exterior bearing is unresolved.</p>`;
  const assembly=supportAssembly(),key=assembly?`${assembly.id}:${assembly.kind}:${assembly.supportedFloor}:${assembly.axis}:${assembly.columns?.map(p=>p.id).join(',')||''}`:'';
  $('supportAssemblyEditor').hidden=!assembly;
  if(key!==supportEditorKey){
    supportEditorKey=key;
    if(assembly){
      $('supportEditorTitle').textContent=`Edit ${ordinarySelectionName(assembly.id)}`;
      const along=assembly.axis==='length'?'length':'width',cross=assembly.axis==='length'?'width':'length';
    const beam=assembly.kind==='beam_columns';
      $('supportAssemblyFields').innerHTML=`<label for="supportAxis">Member direction <select id="supportAxis"><option value="length"${assembly.axis==='length'?' selected':''}>Along building length</option><option value="width"${assembly.axis==='width'?' selected':''}>Along building width</option></select></label>${supportInput('supportPosition',`Position across ${cross}`)}<div class="fieldpair">${supportInput('supportStart',`Start along ${along}`)}${supportInput('supportEnd',`End along ${along}`)}</div>${beam?`${supportMaterials(assembly.beam.material,'supportBeamMaterial','Beam material')}<div class="fieldpair">${supportInput('supportBeamWidth','Beam width')}${supportInput('supportBeamDepth','Beam depth')}</div><p class="group-note">Manual concept section. Width is across the beam; depth is vertical. Glulam is sourced separately through US partners; no catalog member size or strength is assigned.</p><div class="support-posts">${assembly.columns.map((p,i)=>`<details class="support-post"${assembly.columns.length<=2?' open':''}><summary>Post ${i+1}</summary><p class="group-note">Technical ID: ${escapeHtml(p.id)}</p>${supportInput(`supportPostAt${i}`,`Position along ${along}`)}${supportMaterials(p.material,`supportPostMaterial${i}`,'Post material')}<div class="fieldpair">${supportInput(`supportPostWidth${i}`,'Post width · building length')}${supportInput(`supportPostDepth${i}`,'Post depth · building width')}</div><p class="group-note">Manual section: width follows building length (world X), depth follows building width (world Y), independent of beam direction. Height follows the occupied story and beam underside; roof members follow the roof profile.</p><button data-support-delete-post="${escapeHtml(p.id)}">Delete post</button></details>`).join('')}</div><button id="supportAddPost">Add post</button>`:`<label for="supportWallLayup">CLT wall layup <select id="supportWallLayup">${['TL300S','TL500S','TL700S'].map(layup=>{const record=catalog.find(p=>p.layup===layup);return `<option value="${layup}"${assembly.layup===layup?' selected':''}>${escapeHtml(layup)}${record?` · ${smallDimension(record.thickness_in)}`:''}</option>`;}).join('')}</select></label><p class="group-note">Wall thickness comes from the selected CLT catalog layup. Tops reach the selected floor or roof underside; roof clips follow the actual roof planes.</p>`}<p class="group-note">Only a covered transverse bearing interval can split its actual floor or roof domain. Partial and parallel assemblies do not shorten unrelated spans. Roof beam width is horizontal and depth is vertical; raked sections and face-transition connections are concepts. Butt seams and bearing remain unresolved.</p>`;
      $('supportAssemblyFields').querySelectorAll('[data-field]').forEach(wireNumeric);
    }else $('supportAssemblyFields').innerHTML='';
  }
  $('supportZoneSummary').textContent=zones.length?String(zones.length):'None';
  $('supportZoneList').innerHTML=zones.map(z=>`<div class="support-list-row"><button data-support-zone-select="${escapeHtml(z.id)}" aria-pressed="${z.id===supportZoneId}">Keep-open area ${zones.indexOf(z)+1} · ${escapeHtml(dimension(z.width))} × ${escapeHtml(dimension(z.depth))}</button><button data-support-zone-delete="${escapeHtml(z.id)}" aria-label="Delete ${escapeHtml(z.id)}">×</button></div>`).join('');
  const zone=supportZone(),zoneKey=zone?.id||'';$('supportZoneEditor').hidden=!zone;
  if(zoneKey!==supportZoneEditorKey){supportZoneEditorKey=zoneKey;$('supportZoneEditor').innerHTML=zone?`<p class="support-editor-label">Edit keep-open area · occupied Floor ${zone.story}</p><div class="fieldpair">${supportInput('supportZoneX','Length coordinate')}${supportInput('supportZoneY','Width coordinate')}</div><div class="fieldpair">${supportInput('supportZoneWidth','Length of rectangle')}${supportInput('supportZoneDepth','Width of rectangle')}</div>${supportInput('supportHeadroom','Optional minimum headroom',{optional:true})}<p class="group-note">An empty headroom field leaves vertical clearance unspecified. Wall and post footprint conflicts are still checked.</p>`:'';$('supportZoneEditor').querySelectorAll('[data-field]').forEach(wireNumeric);}
  syncSupportInputs($('supportGroup'));syncSupportInputs($('supportZoneControls'));renderSupportReview();updateSupportAvailability();
}
function supportFacts(){
  const supports=model?.supports||{},bays=(supports.bays||[]).filter(b=>assemblyTargetMatches(b)),members=(supports.members||[]).filter(m=>assemblyTargetMatches(m)),layout=supportLayout();
  const conflicts=(supports.conflicts||[]).filter(c=>(c.ownerStoryIndex??c.storyIndex)===supportOwnerStory()-1||layout.assemblies.some(a=>a.id===c.assemblyId&&assemblyTargetMatches(a)));
  const chains=(supports.loadPath?.assemblies||[]).filter(a=>assemblyTargetMatches(a));
  return {supports,bays,members,conflicts,chains};
}
function renderSupportReview(){
  if(!model)return;
  const {supports,bays,members,conflicts,chains}=supportFacts();
  const spans=bays.map(b=>`<div class="reviewline"><b>${escapeHtml(b.id)}</b>${b.faceId||b.surfaceId?` · ${escapeHtml(b.faceId||b.surfaceId)}`:''}<br>${b.supportedFloor==='roof'||b.targetKind==='roof'?`Projected clear span ${escapeHtml(dimension(b.projectedClearSpanIn??b.panelProjectedClearSpanIn))} · roof-face clear span ${escapeHtml(dimension(b.slopeClearSpanIn??b.panelClearSpanIn))} · roof-face centerline interval ${escapeHtml(dimension(b.panelSurfaceLengthIn))} · ${escapeHtml(b.supportCondition||'bearing unresolved')}${b.fullySupported===false?' · missing modeled end bearing':''}`:`Panel clear span ${escapeHtml(dimension(b.panelClearSpanIn??b.clearPanelSpanIn))} · panel cut length ${escapeHtml(dimension(b.panelCutLengthIn??b.requiredPanelLengthIn??b.panelStockLengthIn))}`}</div>`).join('');
  const beamSpans=members.filter(m=>m.application==='beam'||m.kind==='beam').map(m=>`<div class="reviewline"><b>${escapeHtml(m.id)}</b><br>${m.supportedFloor==='roof'?'Roof-profile beam clear spans':'Beam clear spans'} between post faces: ${(m.beamClearSpansIn||[]).map(dimension).map(escapeHtml).join(' · ')||'Unresolved'}.${m.supportedFloor==='roof'?` Projected beam clear spans: ${(m.beamProjectedClearSpansIn||[]).map(dimension).map(escapeHtml).join(' · ')||'Unresolved'}.`:''}</div>`).join('');
  const flags=[...conflicts.map(c=>message(c)),...chains.flatMap(c=>c.flags||[]).map(message),...(supports.loadPath?.flags||[]).filter(f=>!f.assemblyId||chains.some(c=>c.assemblyId===f.assemblyId)).map(message)];
  $('supportReview').innerHTML=`<p class="support-status"><strong>Structural source status: NOT_EVALUATED</strong></p><p class="group-note">Panel clear span is between bearing faces. Roof-face distance follows the slope; projected distance is horizontal in plan. Actual panel cut lengths, including model allowances, appear with individual pieces and catalog stock. Beam clear span is between post faces. Stock fit supplies no capacity or adequate-bearing result.</p>${spans||'<p class="group-note">No split panel bays are modeled for this target.</p>'}${beamSpans}<p class="group-note">Load chain: ${chains.length?chains.map(c=>`${c.assemblyId}: ${c.verticalAlignment.replaceAll('_',' ')}`).map(escapeHtml).join(' · '):'No interior support chain modeled'}. Foundation is unsized. Floor/roof bearing, overhangs, ridge/hip transitions, transfers, connections and source applicability remain unresolved.</p>${flags.length?`<div class="support-conflicts">${[...new Set(flags)].map(f=>`<p>${escapeHtml(f)}</p>`).join('')}</div>`:''}<p class="group-note">Retrieved CLT tables are not evaluated for this incomplete boundary and bearing model. They do not provide beam/post strengths, member sizes, cantilever or balcony approval. ESR dry-service equilibrium moisture is below 16%; roof cover alone does not establish suitability.</p><div class="source-links"><a href="${sourcePaths.manual}" target="_blank" rel="noopener">Sterling design manual</a><a href="${sourcePaths.spec}" target="_blank" rel="noopener">CLT specification guide</a><a href="${sourcePaths.esr}" target="_blank" rel="noopener">ESR-5053</a></div>`;
}
function updateSupportAvailability(){
  const stale=!model||errors.size>0||!!planPreview;
  for(const id of ['supportAddWall','supportAddBeam','supportCompare','supportAddZone','supportShow'])$(id).disabled=!!stale;
  $('supportDialog').querySelectorAll('[data-support-apply]').forEach(button=>button.disabled=!!(stale||!supportSnapshot||!equal(state,supportSnapshot)||supportCandidates[Number(button.dataset.supportApply)]?.applicable===false));
}
function supportError(error){const text=friendlyPlacementError(error);$('supportActionError').hidden=false;$('supportActionError').textContent=text;notice(text,true);}
function changeSupports(change){
  if(!finishEdit()||errors.size||planPreview){supportError(new Error('Correct or cancel the current input or footprint draft first.'));return false;}finishViewerEdit();
  try{const next=clone(state);if(!next.supportLayout)next.supportLayout=clone(supportLayout());change(next.supportLayout,next);applyState(next);$('supportActionError').hidden=true;return true;}catch(error){fillSupportFields();supportError(error);return false;}
}
function nextSupportId(prefix,layout=supportLayout()){
  const used=new Set([...layout.assemblies.map(a=>a.id),...layout.assemblies.flatMap(a=>a.columns?.map(p=>p.id)||[]),...layout.keepOpenZones.map(z=>z.id)]);let i=1;while(used.has(`${prefix}-${i}`))i++;return `${prefix}-${i}`;
}
function supportSeed(kind,next,target=supportFloor,requestedAxis=null){
  const context=createSupportContext(next),owner=supportOwnerStory(target,next)-1;
  const rects=context.occupiedDomains.filter(d=>(d.ownerStoryIndex??d.storyIndex)===owner);
  const face=context.roofDomains[0],grain=target==='roof'?(Math.abs(face?.lengthAxis?.[0]||0)>Math.abs(face?.lengthAxis?.[1]||0)?'length':'width'):next.floorAxis;
  const axis=requestedAxis||(grain==='width'?'length':'width'),alongX=axis==='length';
  const half=(kind==='bearing_wall'?catalog.find(p=>p.layup===next.wallPly)?.thickness_in||model.t:6)/2;
  const crossSize=next[alongX?'width':'length'],positions=[crossSize/2,...rects.flatMap(d=>{const lo=alongX?d.y0:d.x0,hi=alongX?d.y1:d.x1;return[(lo+hi)/2,lo+(hi-lo)/3,hi-(hi-lo)/3];})];
  const seeds=[];
  for(const position of [...new Set(positions)]){
    const intervals=rects.filter(d=>position-half>=(alongX?d.y0:d.x0)-1e-6&&position+half<=(alongX?d.y1:d.x1)+1e-6).map(d=>[alongX?d.x0:d.y0,alongX?d.x1:d.y1]).sort((a,b)=>a[0]-b[0]);
    const merged=[];for(const interval of intervals){const last=merged.at(-1);if(last&&interval[0]<=last[1]+1e-6)last[1]=Math.max(last[1],interval[1]);else merged.push([...interval]);}
    for(const [start,end] of merged)if(end-start>(kind==='beam_columns'?12:1))seeds.push({axis,position,start,end});
  }
  seeds.sort((a,b)=>(b.end-b.start)-(a.end-a.start)||Math.abs(a.position-crossSize/2)-Math.abs(b.position-crossSize/2)||a.position-b.position);
  if(!seeds.length)throw Error('No connected occupied interior interval can contain this initial support footprint. Review the current recess and dimensions.');
  return seeds[0];
}
function addSupport(kind){
  let id;const old=supportAssemblyId;
  const applied=changeSupports((layout,next)=>{
    id=nextSupportId(kind==='bearing_wall'?'wall':'beam',layout);supportAssemblyId=id;
    const base={id,supportedFloor:supportFloor,kind,...supportSeed(kind,next)};
    if(kind==='bearing_wall')layout.assemblies.push({...base,layup:next.wallPly});
    else{const first=nextSupportId('post',layout);layout.assemblies.push({...base,beam:{material:'glulam',width:6,depth:12},columns:[{id:first,at:base.start+3,material:'glulam',width:6,depth:6}]});const item=layout.assemblies.at(-1);item.columns.push({id:nextSupportId('post',layout),at:base.end-3,material:'glulam',width:6,depth:6});}
  });
  if(applied){selectSupportAssembly(id);notice(kind==='bearing_wall'?'CLT support wall added within the occupied plan.':'Beam and posts added with editable 6 × 12 in and 6 × 6 in concept sections. These are chosen assumptions.');}else{supportAssemblyId=old;fillSupportFields();}
}
function selectSupportAssembly(id,{selectModel=true}={}){
  if(!finishEdit()||errors.size){supportError(new Error('Correct or cancel the current input before selecting another assembly.'));return;}
  const assembly=supportLayout().assemblies.find(a=>a.id===id);if(!assembly)return;
  supportAssemblyId=id;supportFloor=assembly.supportedFloor;$('supportGroup').open=true;fillSupportFields();$('supportAssemblyEditor').open=true;
  if(selectModel){selectedId=id;selectedSupportKind='assembly';applyViewerSelection();renderSelection();renderPlan();}
}
function selectSupportZone(id,{selectModel=true}={}){
  if(!finishEdit()||errors.size){supportError(new Error('Correct or cancel the current input before selecting another rectangle.'));return;}
  const zone=supportLayout().keepOpenZones.find(z=>z.id===id);if(!zone)return;
  supportZoneId=id;supportFloor=zone.story===state.storyHeights.length?'roof':zone.story+1;$('supportGroup').open=true;fillSupportFields();$('supportZoneEditor').closest('details').open=true;
  if(selectModel){selectedId=id;selectedSupportKind='zone';applyViewerSelection();renderSelection();renderPlan();}
}
function invalidateSupports(text='Compare before applying an option.'){
  supportToken++;supportCandidates=[];supportSnapshot=null;$('supportCandidates').innerHTML='';$('supportBaseline').innerHTML='';$('supportCompareStatus').textContent=text;updateSupportAvailability();
}
function candidateQuantity(q,key){
  if(key==='stockCount')return Number.isFinite(q[key])?`${number(q[key],0)}${q.completeStockFit===false?' assigned only':''}`:'Unavailable';
  if(key==='unassignedCount')return Number.isFinite(q[key])?number(q[key],0):'Unavailable';
  return volume(q[key]);
}
function renderSupportCandidates(){
  const target=supportSnapshot?.supportLayout?.manualTargetBayIn??96;
  $('supportBaseline').innerHTML=`<b>Current envelope</b><span>${escapeHtml(dimension(state.length))} × ${escapeHtml(dimension(state.width))} · ${state.storyHeights.length} occupied floors</span><span>Target bay ${escapeHtml(dimension(target))} · chosen assumption</span><span>${number(model.stocks.length,0)} assigned CLT stock panels · ${number(model.bad.length,0)} pieces without stock</span>`;
  $('supportCompareStatus').textContent=supportCandidates.some(c=>c.applicable!==false)?`Compare ${supportCandidates.length} bounded concepts for ${supportTargetLabel()}. Lower stories repeat aligned support patterns where the actual occupied plan permits; connections, transfers and foundation design remain unresolved.`:'No applicable concept avoids the recorded conflicts. Review the explanations or edit keep-open areas.';
  $('supportCandidates').innerHTML=supportCandidates.map((candidate,index)=>{
    const g=candidate.geometry||{},q=candidate.quantities||{},reasons=[...(candidate.conflicts||[]).map(message),...(candidate.unresolved||[]).map(message)],structural=candidate.structural||{status:'NOT_EVALUATED',reasons:[]};
    const beams=(g.members||[]).filter(m=>m.application==='beam'&&m.supportedFloor===supportFloor),beamSpans=beams.flatMap(m=>m.beamClearSpansIn||[]);
    const proposedBeams=(candidate.state?.supportLayout?.assemblies||[]).filter(a=>a.kind==='beam_columns');
    const sections=[...new Set(proposedBeams.flatMap(a=>[`Beam ${smallDimension(a.beam.width)} × ${smallDimension(a.beam.depth)}`,...a.columns.map(p=>`Post ${smallDimension(p.width)} × ${smallDimension(p.depth)}`)]))];
    const spanRows=supportFloor==='roof'?[['Largest projected clear span',dimension(g.maxRoofProjectedClearSpanIn)],['Largest roof-face clear span',dimension(g.maxRoofSlopeClearSpanIn)],['Largest projected interval',dimension(g.maxRoofProjectedIntervalIn)],['Largest roof-face centerline interval',dimension(g.maxRoofSlopeIntervalIn??g.maxRoofSurfaceIntervalIn)],['Largest actual roof panel cut length',dimension(g.maxRoofRequiredPanelCutLengthIn)],['Uncovered roof strips',number(g.unsupportedRoofStripCount,0)],['Bays missing modeled end bearing',number(g.missingRoofBearingBayCount,0)],['Roof bearing review',(g.roofBearingStatus||'unresolved').replaceAll('_',' ')]]:[['Largest panel clear span',dimension(g.maxPanelClearSpanIn)],['Largest panel cut length',dimension(g.maxPanelCutLengthIn??g.maxPanelStockLengthIn)]];
    const rows=[...spanRows,['Manual target',g.meetsManualTarget===null?'Not evaluated geometrically':g.meetsManualTarget?'Met geometrically':'Not met geometrically'],['CLT stock panels',candidateQuantity(q,'stockCount')],['Pieces without stock',candidateQuantity(q,'unassignedCount')],['Purchased CLT',candidateQuantity(q,'purchasedCltVolumeIn3')],['Finished CLT',candidateQuantity(q,'demandedCltVolumeIn3')],['CLT bearing walls',candidateQuantity(q,'bearingWallCltVolumeIn3')],['Concept glulam',candidateQuantity(q,'glulamVolumeIn3')],['Concept generic timber',candidateQuantity(q,'genericTimberVolumeIn3')],['Posts',number(g.columnCount,0)],['Support footprint',area(g.occupiedAreaIn2/144)],['Remaining open area',area(g.openAreaIn2/144)]];
    if(supportFloor==='roof'){const projected=beams.flatMap(m=>m.beamProjectedClearSpansIn||[]);if(projected.length)rows.splice(2,0,['Projected beam clear spans',projected.map(dimension).join(' · ')]);}if(beamSpans.length)rows.splice(2,0,[supportFloor==='roof'?'Roof-profile beam clear spans':'Beam clear spans',beamSpans.map(dimension).join(' · ')]);
    return `<article class="support-candidate"><header><b>${escapeHtml(candidate.label)}</b><span>Geometry rank ${number(candidate.rank,0)}</span></header><p class="support-status">Engineering review needed${candidate.applicable===false?' · layout conflict':''}</p><p class="support-replacement-scope">${escapeHtml(candidate.replacementScope?.description||(supportFloor==='roof'?'Apply replaces the roof support pattern and its reviewed lower-story chain.':'Apply replaces supports through this floor and preserves roof assemblies.'))}</p>${sections.length?`<p class="support-concept-sections">Chosen manual sections: ${sections.map(escapeHtml).join(' · ')}. ${supportFloor==='roof'?'Roof beam width is horizontal and depth vertical; raked transitions need connection design. ':''}No required or safe sizes are calculated.</p>`:'<p class="support-concept-sections">Wall thickness follows the chosen CLT layup. Wall capacity and bearing are not evaluated.</p>'}<dl class="piece-facts">${rows.map(([label,value])=>`<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join('')}</dl><details><summary>Assumptions &amp; unresolved checks</summary><p>Technical structural status: ${escapeHtml(structural.status)}</p>${[...(candidate.assumptions||[]).map(message),...reasons,...(structural.reasons||[]).map(message)].map(text=>`<p>${escapeHtml(text)}</p>`).join('')}</details><button class="primary" data-support-apply="${index}"${candidate.applicable===false?' disabled':''}>Apply this support layout</button></article>`;
  }).join('');updateSupportAvailability();
}
async function compareSupports(){
  try{assertExport();}catch(error){supportError(error);return;}
  if($('takeoff').open)$('takeoff').close();if($('efficiencyDialog').open)$('efficiencyDialog').close();
  supportRestoreInspector=$('designInspector').classList.contains('mobile-open');if(supportRestoreInspector)setMobileInspector(false);
  invalidateSupports();supportSnapshot=clone(state);const token=++supportToken,targetFloor=supportFloor;
  $('supportDialog').showModal();$('supportCompareStatus').textContent='Building and measuring bounded support concepts…';
  try{await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));const {recommendSupports}=await import('./support-recommendations.mjs');if(token!==supportToken)return;
    const result=recommendSupports(clone(supportSnapshot),{supportedFloor:targetFloor,evaluateState:next=>createModels(next)});
    if(token!==supportToken||!equal(state,supportSnapshot))return;
    supportCandidates=Array.isArray(result)?result:result.candidates||[];renderSupportCandidates();
  }catch(error){if(token===supportToken){supportCandidates=[];$('supportCompareStatus').textContent=`Comparison could not run: ${error.message}`;}}
}
function applySupportCandidate(index){
  if(!supportSnapshot||!equal(state,supportSnapshot)||errors.size||planPreview){invalidateSupports('The design changed or has an unfinished edit. Compare again before applying.');return false;}
  const candidate=supportCandidates[index];if(!candidate||candidate.applicable===false)return false;
  try{const label=candidate.label,next=clone(candidate.state),preserved=clone(next);preserved.supportLayout.assemblies=clone(state.supportLayout.assemblies);
    if(!equal(preserved,state))throw Error('This option changed inputs beyond support assemblies. Compare again; the current design is retained.');
    if(supportFloor!=='roof'&&!equal(next.supportLayout.assemblies.filter(a=>a.supportedFloor==='roof'),state.supportLayout.assemblies.filter(a=>a.supportedFloor==='roof')))throw Error('A floor option must preserve the existing roof assemblies. The current design is retained.');
    supportAssemblyId=null;supportZoneId=null;applyState(next);$('supportDialog').close();notice(`Applied ${label}. Undo restores the previous support layout. Structural source status remains NOT_EVALUATED.`);return true;
  }catch(error){$('supportCompareStatus').textContent=`Could not apply: ${error.message}`;return false;}
}
function isFloorPiece(piece){return piece.application==='floor'||piece.application==='balcony';}
function clampFloorView(){
  const top=state.storyHeights.length-2;
  if(floorMode==='only'&&top<0){floorMode='all';floorLevel=null;selectedId=null;}
  else if(floorMode==='only')floorLevel=Math.max(0,Math.min(top,Number.isInteger(floorLevel)?floorLevel:0));
  else if(floorMode==='through')floorLevel=Math.max(-1,Math.min(top,Number.isInteger(floorLevel)?floorLevel:top));
  else{floorMode='all';floorLevel=null;}
}
function floorViewLabel(){return floorMode==='all'?'Whole building':floorMode==='only'?`Only Floor ${floorLevel+2} slab`:`Through Floor ${floorLevel+2}`;}
function effectiveRoofVisible(){return $('roofVisible').checked&&floorMode==='all';}
function planSlabLevel(){return floorMode==='only'?floorLevel:floorMode==='through'?floorLevel:effectiveRoofVisible()?null:state.storyHeights.length-2;}
function shownPlanPieces(){const level=planSlabLevel();return !model?[]:level===null?model.pieces.filter(p=>p.application==='roof'):level<0?[]:model.pieces.filter(p=>isFloorPiece(p)&&p.storyIndex===level);}
function fillFloorView(){
  const count=state.storyHeights.length;
  $('floorToolbar').hidden=false;
  const only=Array.from({length:count-1},(_,i)=>`<option value="${i}">Only Floor ${i+2} slab${model.pieces.some(p=>p.application==='balcony'&&p.storyIndex===i)?' + balcony':''}</option>`).join('');
  const through=Array.from({length:count},(_,i)=>`<option value="through:${i-1}">Through Floor ${i+1}${i===0?' · ground level':''}</option>`).join('');
  $('floorView').innerHTML='<option value="">Whole building</option>'+(only?`<optgroup label="Only this slab">${only}</optgroup>`:'')+`<optgroup label="Everything through floor">${through}</optgroup>`;
  $('floorView').value=floorMode==='all'?'':floorMode==='through'?`through:${floorLevel}`:String(floorLevel);
  $('roofVisible').disabled=floorMode!=='all';
  let note=floorMode==='all'?($('roofVisible').checked?'All pieces shown.':'Roof hidden.'):'Roof hidden in this floor view.';
  if(planVisible){const level=planSlabLevel();note+=level===null?' Plan shows roof panels.':level<0?' Plan shows wall outlines; ground slab excluded.':` Plan shows Floor ${level+2} slab${model.pieces.some(p=>p.application==='balcony'&&p.storyIndex===level)?' + balcony':''}${floorMode==='through'?' above overlapping lower floors':''}.`;}
  $('floorViewNote').textContent=note+' Quantities cover the whole building.';
  scheduleMobileStageHeight();
}
let mobileStageFrame=0;
function scheduleMobileStageHeight(){cancelAnimationFrame(mobileStageFrame);mobileStageFrame=requestAnimationFrame(syncMobileStageHeight);}
function syncMobileStageHeight(){
  const stage=$('stage'),dock=$('designInspector');
  if(!matchMedia('(max-width:740px)').matches||!document.body.classList.contains('controls-open')){stage.style.removeProperty('--mobile-stage-height');dock.style.removeProperty('height');dock.style.removeProperty('min-height');return;}
  const roomForDock=innerHeight-stage.getBoundingClientRect().top-205;
  dock.style.minHeight='140px';dock.style.height=`${Math.max(140,Math.min(Math.max(280,innerHeight*.44),roomForDock))}px`;
  const available=dock.getBoundingClientRect().top-stage.getBoundingClientRect().top-10;
  const preferred=Math.max(205,Math.min(innerHeight*.26,280));
  stage.style.setProperty('--mobile-stage-height',`${Math.max(200,Math.min(preferred,available))}px`);
}
function fillRecessFields(){
  const cross=state.ridge==='length'?'width':'length',along=state.ridge==='length'?'length':'width';
  $('recessDirectionNote').textContent=`Front and Back follow the selected end-wall reference direction. Front is at the starting ${along} edge; Back is at the opposite edge. Partial sections are measured across the building ${cross} from its starting side. Changing this direction rotates these ends.`;
  $('recessRoofNotice').hidden=true;
  const active=['front','back'].filter(end=>state.recess?.[end]);
  $('recessSummary').textContent=active.length?active.map(end=>end==='front'?'Front':'Back').join(' + '):'Off';
  for(const end of ['front','back']){
    const prefix='recess'+(end==='front'?'Front':'Back'),spec=state.recess?.[end],details=model?.recess?.ends?.find(item=>item.end===end);
    $(prefix+'Enabled').checked=!!spec;$(prefix+'Fields').hidden=!spec;
    for(const key of ['Depth','Start','Width'])$(prefix+key).disabled=!spec||(key!=='Depth'&&spec.segment===null);
    $(prefix+'Mode').value=spec?.segment?'partial':'whole';$(prefix+'Segment').hidden=!spec?.segment;
    $(prefix+'Balcony').innerHTML='<option value="">No balcony</option>'+Array.from({length:state.storyHeights.length-1},(_,i)=>`<option value="${i+2}">Floor ${i+2} balcony</option>`).join('');
    $(prefix+'Balcony').value=spec?.balconyFloor===null||!spec?'':String(spec.balconyFloor);$(prefix+'Balcony').disabled=state.storyHeights.length===1;
    $(prefix+'Clear').textContent=details?`Clear width between walls: ${dimension(details.clearWidthIn)}. Inset depth: ${dimension(details.depth)}.`:'';
    $(prefix+'Access').textContent=state.storyHeights.length===1?'Balconies need an existing upper floor. Access still requires design; no opening is generated.':spec?.balconyFloor!==null&&spec?'Access to this balcony is required. No door opening is generated. Confirm the access design.':'No balcony deck is added. Access remains a design requirement; no door opening is generated.';
  }
}
function recessActionError(error){
  const text=error.message||String(error);
  $('recessActionError').hidden=false;$('recessActionError').textContent=text;notice(text,true);
}
function changeRecess(end,change){
  finishEdit();finishViewerEdit();if(errors.size||planPreview){fillFields();notice('Correct or cancel the current input or footprint draft first.',true);return;}
  const next=clone(state);
  try{change(next);applyState(next);}catch(error){fillFields();recessActionError(error);}
}
function provenanceLinks(records=[]){
  const seen=new Set();return records.map(record=>{
    const path=sourcePaths[record.source_id];if(!path)return '';
    const key=path+'#page='+record.pdf_page;if(seen.has(key))return '';seen.add(key);
    return `<a href="${escapeHtml(key)}" target="_blank" rel="noopener" title="${escapeHtml(record.locator||'')}">${escapeHtml(record.source_id==='manual'?'Manual':record.source_id==='spec'?'Spec guide':record.source_id==='esr'?'ESR':'WoodWorks')} p${escapeHtml(record.pdf_page)}</a>`;
  }).join('');
}
function renderModelInfo(){
  if(!model)return;
  $('sizeLabel').textContent=`${dimension(state.length)} × ${dimension(state.width)} · ${floorMode==='all'?`${state.storyHeights.length} occupied ${state.storyHeights.length===1?'floor':'floors'}`:floorViewLabel()}`;
  $('buildingSummary').textContent=`${state.storyHeights.length} occupied ${state.storyHeights.length===1?'floor':'floors'}`;
  $('roofSummary').textContent=state.roof==='flat'?'Flat':`${state.roof[0].toUpperCase()+state.roof.slice(1)} · ${number(state.pitch)}/12`;
  const rule=joints.records.find(r=>r.id===state.joint);
  $('jointSummary').textContent=state.joint==='recessed_spline'?'Spline':state.joint==='half_lap'?'Half-lap':'Butt';
  const lapCopy=state.joint==='half_lap'?`<p>Raw lap profile: ${smallDimension(model.joint.nominalOverlapIn)}. Assembled overlap: ${smallDimension(model.joint.effectiveOverlapIn)}. Shoulder clearance: ${smallDimension(model.joint.horizontalClearanceIn)}.</p><p>Lap cuts are equal halves of the panel thickness. Fasteners, tolerances and connection design need review.</p>`:'';
  $('jointInfo').innerHTML=`<b>${escapeHtml(rule?.label||state.joint)}</b><p>${escapeHtml(rule?.machining||'')}</p><p>${number(model.joint.seamLengthFt,1)} ft panel-edge seams · ${number(model.joint.edgeProfileOperations,0)} edge cuts</p>${lapCopy}${state.joint==='recessed_spline'?`<p class="unknown">${state.splineThickness===null?'Plywood thickness unknown · outline only':`${smallDimension(state.splineThickness)} plywood · starting assumption`}</p>`:''}<div class="source-links">${provenanceLinks(rule?.provenance)}</div>`;
  if(state.joint==='recessed_spline'){
    const depth=model.joint.residualDepthClearanceIn,edge=model.joint.horizontalClearanceIn;
    $('splineClearance').innerHTML=`<p>Plywood strip width: ${smallDimension(model.joint.splineWidthIn)}. Recess width: ${smallDimension(model.joint.recessWidthIn)} per edge.</p><p>Side clearance: ${smallDimension(edge)} per edge. Preferred recess depth: ${smallDimension(model.joint.preferredRecessDepthIn)}.</p><p>Depth left after the modeled plywood: ${depth===null?'Unknown · thickness not supplied':smallDimension(depth)}.</p><strong>${depth===0?'The starting thickness fills the recess depth. Confirm actual plywood thickness, grade and fabrication tolerances before finalizing this joint.':'Fasteners, plywood grade and end splices are not specified. Confirm them before fabrication.'}</strong>`;
  }
  const records=[state.wallPly,state.roofPly,...(state.storyHeights.length>1?[state.floorPly]:[])].flatMap(layup=>catalog.find(p=>p.layup===layup)?.provenance||[]);
  $('panelSources').innerHTML=provenanceLinks(records);
  $('stockCount').textContent=model.stocks.length;
  $('fitStatus').textContent=model.bad.length?`${model.bad.length} ${model.bad.length===1?'piece needs':'pieces need'} larger stock`:'All pieces fit stock sizes';
  $('fitStatus').classList.toggle('bad',model.bad.length>0);
  $('takeoffOpen').title=model.bad.length?'Incomplete stock fit; review pieces without stock':'Review quantities, assignments and cut maps';
}
function updateAvailability(){
  const stale=errors.size>0||!!planPreview||!!wallGesture;
  ['save','exportJson','exportCsv','drawerJson','drawerCsv'].forEach(id=>$(id).disabled=!model||stale);
  $('efficiencyOpen').disabled=!model||stale;$('efficiencyRun').disabled=!model||stale;
  ['takeoffOpen','fitStatus'].forEach(id=>$(id).disabled=!model);
  $('previewBadge').hidden=!stale;$('takeoffStale').hidden=!stale;
  $('geometryStatus').textContent=errors.size?'Fix the marked input. The previous model is still shown.':wallGesture?'Wall move preview: release to apply. Escape restores the previous layout.':planPreview?'Footprint draft: release or press Enter to apply. Escape cancels.':model?'Model updated':'Preparing geometry';
  $('geometryStatus').classList.toggle('stale',stale);
  $('undo').disabled=!undoStack.length&&!editSession&&!errors.size;$('redo').disabled=!redoStack.length;
  $('sectionTools').hidden=!$('section').checked||planVisible;
  updateSupportAvailability();guided?.render();
  if(viewer) viewer.setMode(errors.size?'orbit':mode);
}
function selectionMarkup(){
  const piece=selectedSupportKind?null:model?.pieces.find(p=>p.id===selectedId);
  const part=selectedSupportKind?null:solids?.parts.find(p=>p.id===selectedId||p.pieceId===selectedId);
  const outline=selectedSupportKind?null:solids?.outlines?.find(p=>p.id===selectedId);
  const assembly=supportLayout().assemblies.find(a=>selectedSupportKind==='assembly'&&a.id===selectedId||selectedSupportKind!=='zone'&&a.id===(piece?.assemblyId||part?.supportAssemblyId||part?.assemblyId));
  const zone=selectedSupportKind==='zone'?supportLayout().keepOpenZones.find(z=>z.id===selectedId):null;
  if(zone)return `<div class="selected-piece-title">${escapeHtml(zone.id)} <span>Keep-open area · Floor ${zone.story}</span></div><dl class="piece-facts"><dt>Origin</dt><dd>${dimension(zone.x)} × ${dimension(zone.y)}</dd><dt>Rectangle</dt><dd>${dimension(zone.width)} × ${dimension(zone.depth)}</dd><dt>Minimum headroom</dt><dd>${dimension(zone.minHeadroomIn)}</dd><dt>Status</dt><dd>Layout reservation · capacity NOT_EVALUATED</dd></dl><button data-support-zone-select="${escapeHtml(zone.id)}" class="selection-edit">Edit keep-open dimensions</button>`;
  if(assembly&&(selectedSupportKind==='assembly'||!piece||piece.application!=='bearing_wall')){
    const column=assembly.columns?.find(p=>p.id===selectedId||p.id===part?.columnId),section=column||assembly.beam,member=model?.supports?.members.find(m=>m.id===selectedId);
    const sectionRows=section?`<dt>Manual section</dt><dd>${dimension(section.width)} × ${dimension(section.depth)}</dd><dt>Material</dt><dd>${escapeHtml(section.material.replaceAll('_',' '))} · concept</dd>`:'';
    return `<div class="selected-piece-title">${escapeHtml(selectedId)} <span>${column?'Post':assembly.kind==='bearing_wall'?'CLT bearing wall':'Beam + posts'} · under ${escapeHtml(supportUnderLabel(assembly.supportedFloor))}</span></div>${section?`<p class="support-concept-sections">Manual section ${smallDimension(section.width)} × ${smallDimension(section.depth)} · ${escapeHtml(section.material.replaceAll('_',' '))} · NOT_EVALUATED</p>`:'<p class="support-concept-sections">CLT catalog wall layup · NOT_EVALUATED</p>'}<details class="selection-details"><summary>Member details and load path</summary><dl class="piece-facts"><dt>Occupied story</dt><dd>Floor ${supportOwnerStory(assembly.supportedFloor)}</dd>${sectionRows}<dt>Assembly plan interval</dt><dd>${dimension(assembly.end-assembly.start)}</dd>${assembly.supportedFloor==='roof'?`<dt>Member projected length</dt><dd>${dimension(member?.projectedLengthIn)}</dd><dt>Member profile length</dt><dd>${dimension(member?.profileLengthIn)}</dd><dt>Roof face</dt><dd>${escapeHtml(member?.faceId||member?.surfaceId||'See generated member segments')}</dd>`:''}<dt>Beam clear spans</dt><dd>${(member?.beamClearSpansIn||[]).map(dimension).map(escapeHtml).join(' · ')||'See span review'}</dd><dt>Physical volume</dt><dd>${volume(part?.volumeIn3)}</dd><dt>Catalog stock</dt><dd>${assembly.kind==='bearing_wall'?'CLT panel takeoff':'No timber stock length or grade assigned'}</dd><dt>Source status</dt><dd>NOT_EVALUATED</dd></dl><p class="piece-source">Manual dimensions are chosen concept sections. They do not establish adequate size, bearing, connection strength or a complete load path. Foundation, floating supports and transfers require review.</p></details><button data-support-select="${escapeHtml(assembly.id)}" class="selection-edit">Edit assembly and member dimensions</button>`;
  }
  if(!piece&&!part&&!outline)return '';
  if(!piece){
    const item=part||outline;
    if(item.application==='guard'||selectedId.startsWith('guard-'))return `<div class="selected-piece-title">${escapeHtml(selectedId)} <span>Balcony guard requirement</span></div><p class="piece-source">This dashed line marks the open balcony edge at floor level. Guard height, material, attachment, hardware and volume are unknown. A finished guard and access opening are not generated; have an engineer design them.</p>`;
    return `<div class="selected-piece-title">${escapeHtml(selectedId)} <span>Plywood strip</span></div><dl class="piece-facts"><dt>Thickness</dt><dd>${state.splineThickness===null?'Unknown':smallDimension(state.splineThickness)}</dd><dt>Volume</dt><dd>${part?volume(part.volumeIn3):'Unknown · outline only'}</dd><dt>Stock</dt><dd>Separate plywood. Sheet layout and splices have not been specified.</dd><dt>Status</dt><dd>Study geometry; engineering review needed</dd></dl><p class="piece-source">${provenanceLinks(joints.records.find(r=>r.id==='recessed_spline')?.provenance)}</p>`;
  }
  const record=catalog.find(p=>p.id===piece.sku)||catalog.find(p=>p.layup===piece.layup);
  const operations=(piece.operations||[]).map(op=>`${op.kind==='half_lap'?'Half-depth lap':'Edge recess'}: ${smallDimension(op.end-op.start)} wide`).join(' · ');
  const balcony=piece.application==='balcony'?'<p class="recess-notice">Weather-exposed CLT suitability, balcony supports and connections, waterproofing, drainage, guards and safe access need engineering review. No access opening is generated. The panel-edge joint source does not approve balcony use.</p>':'';
  const stock=model.stocks.find(s=>s.id===piece.stockId);
  const spanFacts=('panelClearSpanIn' in piece||piece.targetKind==='roof')?`${piece.targetKind==='roof'||piece.application==='roof'?`<dt>Roof face</dt><dd>${escapeHtml(piece.faceId||piece.surfaceId||piece.regionId)}</dd><dt>Projected clear span</dt><dd>${dimension(piece.projectedClearSpanIn??piece.panelProjectedClearSpanIn)}</dd><dt>Roof-face clear span</dt><dd>${dimension(piece.slopeClearSpanIn??piece.panelClearSpanIn)}</dd>`:`<dt>Panel clear span</dt><dd>${dimension(piece.panelClearSpanIn)}</dd>`}<dt>Actual panel cut length</dt><dd>${dimension(piece.cutLength)}</dd><dt>Catalog stock length</dt><dd>${stock?dimension(stock.length):'Unassigned'}</dd>`:'';
  const supportNote=assembly?`<p class="piece-source">CLT wall supports ${escapeHtml(supportUnderLabel(assembly.supportedFloor))} from occupied Floor ${supportOwnerStory(assembly.supportedFloor)}. Foundation and load chain remain unresolved · source NOT_EVALUATED.</p><button data-support-select="${escapeHtml(assembly.id)}" class="selection-edit">Edit support wall dimensions</button>`:'';
  return `<div class="selected-piece-title">${escapeHtml(piece.id)} <span>${escapeHtml(piece.application)}${isFloorPiece(piece)?` · Floor ${piece.storyIndex+2}${piece.application==='floor'?' slab':''}`:''}</span></div><dl class="piece-facts"><dt>Size before shaping</dt><dd>${dimension(piece.cutWidth)} × ${dimension(piece.cutLength)}</dd>${spanFacts}<dt>CLT thickness</dt><dd>${smallDimension(piece.thickness)}</dd><dt>Outer-layer direction</dt><dd>${escapeHtml(axisLabel(piece.strongAxis))}</dd><dt>Stock panel</dt><dd class="piece-fit ${piece.stockId?'':'bad'}">${piece.stockId?`${escapeHtml(piece.stockId)} · ${escapeHtml(piece.sku)}`:'Needs a larger stock panel'}</dd><dt>Covered surface area</dt><dd>${area(piece.area/144)}</dd><dt>CLT remaining after cuts</dt><dd>${volume(part?.volumeIn3)}</dd></dl><p class="piece-operations">${operations?escapeHtml(operations):'No edge cuts on this piece.'}</p>${balcony}${supportNote}<p class="piece-source">Size before shaping is the rectangular cut before slopes, laps and recesses are machined. Panel clear span and beam clear span are separate support geometry measures. Catalog stock length describes cutting stock; it does not approve a span. Shared overlap is counted once in covered area. Study geometry; engineering review needed.<br>${provenanceLinks(record?.provenance)}${operations?provenanceLinks(joints.records.find(r=>r.id===state.joint)?.provenance):''}</p>`;
}
function ordinarySelectionName(id){
  const piece=model?.pieces.find(p=>p.id===id),member=model?.supports?.members.find(p=>p.id===id),zone=supportLayout().keepOpenZones.find(z=>z.id===id);
  if(zone)return `Keep-open area ${supportLayout().keepOpenZones.indexOf(zone)+1}`;
  const assembly=supportLayout().assemblies.find(a=>a.id===id||a.id===(piece?.assemblyId||member?.assemblyId)||a.columns?.some(p=>p.id===id||p.id===member?.columnId));
  if(assembly){const same=supportLayout().assemblies.filter(a=>a.kind===assembly.kind&&a.supportedFloor===assembly.supportedFloor),index=same.indexOf(assembly)+1;if(member?.application==='column')return `Post ${assembly.columns.findIndex(p=>p.id===member.columnId)+1} under beam line ${index}`;return assembly.kind==='bearing_wall'?`Support wall ${index}`:`Beam line ${index}`;}
  const names={wall:'Wall panel',roof:'Roof panel',floor:'Floor panel',gable:'End-wall panel',balcony:'Balcony panel'};return names[piece?.application]||'Selected member';
}
function renderSelection(){
  let markup=selectionMarkup();
  if(markup&&guided){markup=markup.replace(/(<div class="selected-piece-title">)[^<]+/,`$1${escapeHtml(ordinarySelectionName(selectedId))} `).replaceAll('NOT_EVALUATED','Engineering review needed');markup+=`<details class="selection-details"><summary>Technical identifiers</summary><p>${escapeHtml(selectedId)} · structural status NOT_EVALUATED</p></details>`;}
  $('selected').innerHTML=markup||'<p class="muted">Select a piece in the model or quantities list to see its size, stock panel and edge cuts.</p>';
  $('clearSelection').hidden=!markup;$('takeoffSelected').hidden=!markup;$('takeoffSelected').innerHTML=markup;
  $('designInspector').dataset.selected=markup?'true':'false';$('selectionPanel').hidden=!markup;
  document.querySelectorAll('[data-piece]').forEach(el=>{
    const selected=!selectedSupportKind&&el.dataset.piece===selectedId;
    if(el.tagName==='tr'||el.tagName==='TR')el.classList.toggle('is-selected',selected);
    if(el.tagName==='BUTTON'){el.classList.toggle('active',selected);el.setAttribute('aria-pressed',selected?'true':'false');}
    if(el.classList.contains('blank'))el.classList.toggle('selected',selected);
  });
}
function selectPiece(id,metadata={}){selectedId=id;selectedSupportKind=null;const item=model?.pieces.find(p=>p.id===id)||solids?.parts.find(p=>p.id===id)||model?.supports?.members.find(p=>p.id===id);const assemblyId=metadata.assemblyId||item?.supportAssemblyId||item?.assemblyId;if(metadata.kind==='support_zone'){selectSupportZone(id,{selectModel:false});selectedSupportKind='zone';}else if(assemblyId)selectSupportAssembly(assemblyId,{selectModel:false});else if(!item&&supportLayout().keepOpenZones.some(z=>z.id===id)){selectSupportZone(id,{selectModel:false});selectedSupportKind='zone';}applyViewerSelection();renderSelection();renderPlan();if(id)$('announcement').textContent=`Selected ${id}. Piece details updated.`;}
function quantityRow(label,value){return `<div class="quantity-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;}
function signedDimension(value){return units==='feet'?formatArchitectural(value,{signed:true,precision:3}):`${value>0?'+':value<0?'−':''}${dimension(Math.abs(value))}`;}
function signedPercent(value){return `${value>0?'+':''}${number(value,2)}%`;}
function invalidateEfficiency(text='Run the comparison before applying an option.'){
  efficiencyToken++;efficiencyResult=null;efficiencySnapshot=null;
  $('efficiencyCandidates').innerHTML='';$('efficiencyBaseline').innerHTML='';$('efficiencySearchNote').textContent='';
  $('efficiencyStatus').textContent=text;$('efficiencyRun').textContent='Compare nearby dimensions';updateAvailability();
}
function comparisonMetric(item,key){
  if(item.completeStockFit===false){
    if(key==='stockCount')return Number.isFinite(item.partialStockCount)?`${item.partialStockCount} assigned only`:'Incomplete';
    return 'Incomplete stock fit';
  }
  if(key==='stockCount')return number(item.stockCount,0);
  if(key==='purchasedAreaFt2')return area(item.purchasedAreaFt2);
  if(key==='volumeUtilization')return Number.isFinite(item.volumeUtilization)?`${number(item.volumeUtilization*100,1)}%`:'Unavailable';
  return volume(item[key]);
}
function renderEfficiency(){
  if(!efficiencyResult)return;const {status,baseline,candidates,search}=efficiencyResult;
  const incomplete=baseline.completeStockFit===false;
  $('efficiencyBaseline').innerHTML=`<div class="efficiency-baseline"><b>Current dimensions</b><span>${escapeHtml(dimension(baseline.length))} × ${escapeHtml(dimension(baseline.width))}</span><span>${incomplete?`Incomplete stock fit · ${number(baseline.unassignedCount,0)} unassigned pieces`:`${number(baseline.stockCount,0)} stock panels · ${escapeHtml(volume(baseline.purchasedCltVolumeIn3))} purchased CLT`}</span></div>`;
  const statusText={purchase_reduction:'These options use less purchased CLT. Review the dimension and area changes before applying.',same_purchase_less_scrap:'These options use the same purchased CLT and stock-panel count, with less calculated scrap. They do not reduce purchasing.',no_improvement:'No option used less purchased CLT or less calculated scrap within these limits. Keep the current dimensions or widen the search limits.',current_infeasible:candidates.length?'The current footprint has incomplete stock fit. These nearby options achieve a complete stock fit; review the changed footprint.':'The current footprint has incomplete stock fit. No feasible improvement was found within these bounds.'};
  $('efficiencyStatus').textContent=statusText[status]||'Review the comparison before applying.';
  $('efficiencyCandidates').innerHTML=candidates.map((candidate,index)=>{
    const title={purchase_reduction:'Less purchased CLT',same_purchase_less_scrap:'Same purchase, less scrap',feasible_rescue:'Complete stock fit'}[candidate.improvementType]||'Nearby footprint';
    const rows=[['Length',dimension(baseline.length),dimension(candidate.length)],['Length change','—',signedDimension(candidate.deltaLengthIn)],['Width',dimension(baseline.width),dimension(candidate.width)],['Width change','—',signedDimension(candidate.deltaWidthIn)],['Footprint area',area(baseline.length*baseline.width/144),`${area(candidate.length*candidate.width/144)} (${signedPercent(candidate.areaChangePct)})`],['Purchased CLT area',comparisonMetric(baseline,'purchasedAreaFt2'),comparisonMetric(candidate,'purchasedAreaFt2')],['Purchased CLT volume',comparisonMetric(baseline,'purchasedCltVolumeIn3'),comparisonMetric(candidate,'purchasedCltVolumeIn3')],['Stock panels',comparisonMetric(baseline,'stockCount'),comparisonMetric(candidate,'stockCount')],['Scrap volume',comparisonMetric(baseline,'wasteVolumeIn3'),comparisonMetric(candidate,'wasteVolumeIn3')],['Potential offcuts',comparisonMetric(baseline,'potentialOffcutVolumeIn3'),comparisonMetric(candidate,'potentialOffcutVolumeIn3')],['CLT volume used',comparisonMetric(baseline,'volumeUtilization'),comparisonMetric(candidate,'volumeUtilization')],['Pieces without stock',number(baseline.unassignedCount,0),number(candidate.unassignedCount,0)]];
    return `<article class="efficiency-candidate"><header><b>Option ${index+1}</b><span>${escapeHtml(title)}</span></header><table class="efficiency-table"><thead><tr><th>Measure</th><th>Current</th><th>Proposed</th></tr></thead><tbody>${rows.map(([label,current,proposed])=>`<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(current)}</td><td>${escapeHtml(proposed)}</td></tr>`).join('')}</tbody></table><p class="muted">Finished CLT volume ÷ purchased CLT volume. Scrap includes shaping, edge cuts and saw cuts. Potential reusable leftovers are separate.</p><button class="primary" data-efficiency-apply="${index}">Apply dimensions</button></article>`;
  }).join('');
  const evaluated=search?.evaluatedCount??search?.evaluated??search?.candidateCount;
  $('efficiencySearchNote').textContent=`Bounds: ±${dimension(Number($('efficiencyDelta').value))} per dimension and ±${$('efficiencyArea').value}% footprint area.${Number.isFinite(evaluated)?` ${number(evaluated,0)} nearby footprints evaluated.`:''} Results use the same cutting model; other layouts may perform better. Spans, loads and structural design need engineering review.`;
}
async function runEfficiency(){
  try{assertExport();}catch(error){$('efficiencyStatus').textContent=error.message;return;}
  const token=++efficiencyToken;efficiencyResult=null;efficiencySnapshot=clone(state);
  $('efficiencyCandidates').innerHTML='';$('efficiencyBaseline').innerHTML='';$('efficiencySearchNote').textContent='';$('efficiencyStatus').textContent='Comparing nearby dimensions…';$('efficiencyRun').disabled=true;$('efficiencyRun').textContent='Comparing…';
  try{
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    const {suggestEfficientDimensions}=await import('./efficiency.mjs');
    if(token!==efficiencyToken)return;
    const result=suggestEfficientDimensions(clone(efficiencySnapshot),catalog,joints,{maxDeltaIn:Number($('efficiencyDelta').value),maxAreaChangePct:Number($('efficiencyArea').value),maxCandidates:3});
    if(token!==efficiencyToken||!equal(state,efficiencySnapshot))return;
    efficiencyResult=result;renderEfficiency();
  }catch(error){if(token===efficiencyToken){efficiencyResult=null;$('efficiencyStatus').textContent=`Comparison could not run: ${error.message}`;}}
  finally{if(token===efficiencyToken){$('efficiencyRun').textContent='Compare nearby dimensions';updateAvailability();}}
}
function openEfficiency(){
  try{assertExport();}catch(error){notice(error.message,true);return;}
  if($('takeoff').open)$('takeoff').close();
  efficiencyRestoreInspector=$('designInspector').classList.contains('mobile-open');
  if(efficiencyRestoreInspector)setMobileInspector(false);
  invalidateEfficiency();$('efficiencyDialog').showModal();runEfficiency();
}
function applyEfficiency(index){
  if(!efficiencyResult||!efficiencySnapshot||!equal(state,efficiencySnapshot)||errors.size||planPreview){invalidateEfficiency('The design changed or has an unfinished edit. Compare again before applying.');return;}
  const candidate=efficiencyResult.candidates[index];if(!candidate)return;
  try{const next=clone(candidate.state);applyState(next,{fit:true});$('efficiencyDialog').close();notice(`Applied ${dimension(next.length)} × ${dimension(next.width)}. Undo restores the previous footprint.`);}catch(error){$('efficiencyStatus').textContent=`Could not apply: ${error.message}`;}
}
function stockSvg(stock){
  const scale=500/stock.length,x=10,y=10,height=stock.width*scale;
  const offcuts=(stock.free||[]).map(f=>`<rect class="offcut" x="${x+f.y*scale}" y="${y+f.x*scale}" width="${Math.max(0,f.l*scale)}" height="${Math.max(0,f.w*scale)}"><title>Remaining rectangle ${escapeHtml(dimension(f.w))} × ${escapeHtml(dimension(f.l))}</title></rect>`).join('');
  const assignments=(stock.assignments||[]).map(a=>{
    const piece=model.pieces.find(p=>p.id===a.piece),fill=piece?.application==='roof'?'#b8c8ba':piece?.application==='floor'?'#c3d0d9':piece?.application==='balcony'?'#87bdb6':'#dfc896';
    const box=`x="${x+a.y*scale}" y="${y+a.x*scale}" width="${a.length*scale}" height="${a.width*scale}"`;
    const label=a.length*scale>48&&a.width*scale>24?`<text x="${x+(a.y+a.length/2)*scale}" y="${y+(a.x+a.width/2)*scale+5}" text-anchor="middle">${escapeHtml(a.piece)}</text>`:'';
    return `<rect class="blank ${a.piece===selectedId?'selected':''}" ${box} fill="${fill}" data-piece="${escapeHtml(a.piece)}" role="button" tabindex="0" aria-label="Inspect ${escapeHtml(a.piece)} on ${escapeHtml(stock.id)}"><title>${escapeHtml(a.piece)} · ${escapeHtml(dimension(a.width))} × ${escapeHtml(dimension(a.length))}</title></rect>${label}`;
  }).join('');
  return `<svg class="stock-map" viewBox="0 0 520 ${height+20}" role="group" aria-label="Cut map for ${escapeHtml(stock.id)}"><rect x="10" y="10" width="500" height="${height}" fill="#eef1e9" stroke="#8e9d86"/>${offcuts}${assignments}</svg>`;
}
function renderTakeoff(){
  if(!model)return;
  const t=model.totals,m=model.materials,incomplete=model.bad.length>0;
  $('method').textContent=`Whole building · ${state.storyHeights.length} occupied floors / ${state.storyHeights.length-1} intermediate slabs · best-found rectangular packing · catalog ${model.catalogVersion}`;
  if(model.pieces.some(p=>p.application==='balcony'))$('method').textContent+=' · includes modeled balcony decks';
  $('takeoffFit').hidden=!incomplete;$('takeoffFit').textContent=`${model.bad.length} pieces do not fit the listed stock sizes (${area(t.unassignedInstalledFt2)} without stock). Review those pieces below and change the dimensions or obtain suitable stock. Shown purchases cover fitted pieces only; complete purchase, waste and utilization totals are unavailable.`;
  const bought=Number.isFinite(t.purchasedFt2)?t.purchasedFt2:t.partialPurchasedFt2;
  const metric=(label,value,note)=>`<div class="metric"><small>${label}</small><strong>${value}</strong><em>${escapeHtml(note)}</em></div>`;
  $('summary').innerHTML=metric(incomplete?'ASSIGNED STOCK ONLY':'PURCHASED STOCK',`${model.stocks.length} panels`,`${area(bought)}${incomplete?' · partial':''}`)+metric('FINISHED PIECES',`${model.pieces.length}`,`${area(t.installedFt2)} covered surface`)+metric('AREA USED',t.utilization===null?'—':`${number(t.utilization*100,1)}%`,incomplete?'Incomplete stock fit':'Covered surface ÷ purchased panel area')+metric('POTENTIAL LEFTOVERS',Number.isFinite(t.reusableFt2)?area(t.reusableFt2):'—',incomplete?'Complete quantity unavailable':`${area(t.scrapFt2)} scrap including kerf`);
  $('failedPieces').innerHTML=incomplete?model.pieces.filter(p=>model.bad.includes(p.id)).map(p=>{
    const available=catalog.filter(c=>c.layup===p.layup),maxWidth=Math.max(...available.map(c=>c.width_in)),maxLength=Math.max(...available.map(c=>c.length_in));
    const condition=p.cutWidth>maxWidth?`This piece is wider than the listed ${dimension(maxWidth)} stock. Reduce its width or confirm a suitable panel with the supplier.`:`This piece is longer than the listed ${dimension(maxLength)} stock in its outer-layer direction. Reduce the required length or confirm suitable stock and an engineered connection. This study does not split pieces across that direction.`;
    return `<div class="failed-piece"><button data-piece="${escapeHtml(p.id)}">${escapeHtml(p.id)}</button>${escapeHtml(p.application)} · needs ${escapeHtml(dimension(p.cutWidth))} × ${escapeHtml(dimension(p.cutLength))}<p>${escapeHtml(condition)} Largest listed stock for this panel type: ${escapeHtml(dimension(maxWidth))} × ${escapeHtml(dimension(maxLength))}.</p></div>`;
  }).join(''):'<p class="muted">Every CLT piece fits a listed stock size. Have an engineer confirm spans, loads, supports and connections.</p>';
  const groups=new Map();model.stocks.forEach(s=>groups.set(s.sku,(groups.get(s.sku)||0)+1));
  $('stockList').innerHTML=`<div class="stock-groups">${[...groups].map(([sku,count])=>{const p=catalog.find(c=>c.id===sku);return `<div class="stock-group"><b>${escapeHtml(sku)}</b>${count} ${count===1?'panel':'panels'}<small>${dimension(p.width_in)} × ${dimension(p.length_in)} · ${smallDimension(p.thickness_in)} thick</small></div>`;}).join('')}</div>`;
  $('cutMaps').innerHTML=model.stocks.map(s=>`<article class="stock-card"><header><b>${escapeHtml(s.id)} · ${escapeHtml(s.sku)}</b><small>${dimension(s.width)} × ${dimension(s.length)}</small></header>${stockSvg(s)}<div class="assignment-list">${s.assignments.map(a=>`<button data-piece="${escapeHtml(a.piece)}" title="${escapeHtml(dimension(a.width))} × ${escapeHtml(dimension(a.length))}">${escapeHtml(a.piece)}</button>`).join('')}</div><p>${s.cuts} rectangular ${s.cuts===1?'cut':'cuts'} · ${smallDimension(state.kerf)} kerf · pale rectangles are remaining stock.</p></article>`).join('');
  $('pieces').innerHTML=model.pieces.map(p=>`<tr data-piece="${escapeHtml(p.id)}"><td><button data-piece="${escapeHtml(p.id)}">${escapeHtml(p.id)}</button></td><td>${escapeHtml(p.application)} / ${escapeHtml(axisLabel(p.strongAxis))}</td><td>${dimension(p.cutWidth)} × ${dimension(p.cutLength)}</td><td>${area(p.area/144)}</td><td class="${p.stockId?'':'bad'}">${p.stockId?`${escapeHtml(p.stockId)} · ${escapeHtml(p.sku)}`:'UNASSIGNED'}</td></tr>`).join('');
  const rows=[['CLT needed after shaping',volume(m.demandedCltVolumeIn3)],['CLT covered by stock assignments',volume(m.assignedCltVolumeIn3)],['CLT stock purchased'+(incomplete?' · assigned only':''),volume(incomplete?m.partialPurchasedCltVolumeIn3:m.purchasedCltVolumeIn3)],['CLT volume used',m.volumeUtilization===null?'Unavailable':`${number(m.volumeUtilization*100,1)}%`],['CLT without a stock assignment',volume(m.unassignedCltVolumeIn3)],['Leftover CLT that may be reusable'+(incomplete?' / assigned only':''),volume(incomplete?m.partialPotentialOffcutVolumeIn3:m.potentialOffcutVolumeIn3)],['Intermediate slab surface',area(t.floorFt2??model.pieces.filter(p=>p.application==='floor').reduce((n,p)=>n+p.area/144,0))],['Side-edge seam length',dimension(model.joint.seamLengthFt*12)],['Edge cuts',number(model.joint.edgeProfileOperations,0)],['Plywood spline area',area(model.joint.plywoodSplineAreaFt2??t.splineAreaFt2)],['Plywood spline volume',state.joint==='recessed_spline'?volume(m.splineVolumeIn3):'Not used'],['Plywood sheets',state.joint==='recessed_spline'?'Not calculated':'Not used'],['Roof height at the low edge',dimension(model.eaveZ)],['Roof rise above the low edge',dimension(model.rise)]];
  if(!(m.warnings||[]).length){rows.push(['Removed by lap and recess cuts',volume(m.machiningRemovedVolumeIn3)],['Removed by slopes and bevels',volume(m.shapeTrimVolumeIn3)]);}
  if(model.recess?.active)rows.push(['Balcony deck surface',area(t.balconyFt2??model.pieces.filter(p=>p.application==='balcony').reduce((n,p)=>n+p.area/144,0))],['Balcony guards and access openings','Not designed; no quantities calculated']);
  if(supportLayout().assemblies.length)rows.push(['CLT interior bearing walls',volume(m.bearingWallCltVolumeIn3)],['Concept glulam members',volume(m.glulamVolumeIn3)],['Concept generic timber members',volume(m.genericTimberVolumeIn3)],['Timber member count',number(m.memberQuantities?.length||0,0)],['Timber stock length / procurement','Unknown; no stock or grade catalog assigned'],['Structural review','Engineering review needed']);
  $('quantities').innerHTML=rows.map(([key,value])=>quantityRow(key,value)).join('');
  const members=m.memberQuantities||[];
  $('supportTimberTakeoff').innerHTML=members.length?`<h3>Concept timber members</h3><p class="muted">Gross volumes use the same closed member solids as the model. Manual sections are chosen assumptions. Glulam procurement through US partners is separate from Sterling CLT. Stock lengths, grades, strengths, hardware and capacity are unresolved.</p><div class="tablewrap"><table><thead><tr><th>Member</th><th>Use / support target</th><th>Material</th><th>Manual section</th><th>Member length</th><th>Gross volume</th><th>Stock / source</th></tr></thead><tbody>${members.map(p=>`<tr data-piece="${escapeHtml(p.id)}"><td><button data-piece="${escapeHtml(p.id)}">${escapeHtml(ordinarySelectionName(p.id))}</button><details><summary>Technical ID</summary>${escapeHtml(p.id)}</details></td><td>${escapeHtml(p.application)} · ${escapeHtml(supportTargetLabel(p.supportedFloor))}</td><td>${escapeHtml(p.material.replaceAll('_',' '))}</td><td>${smallDimension(p.sectionWidthIn)} × ${smallDimension(p.sectionDepthIn)}</td><td>${dimension(p.lengthIn)}</td><td>${volume(p.grossVolumeIn3)}</td><td>Unknown stock · Engineering review needed</td></tr>`).join('')}</tbody></table></div>`:'';
  const warnings=[...(model.review||[]),...(solids.warnings||[]),...(m.warnings||[])].map(message);
  $('review').innerHTML=[...new Set(warnings)].map(text=>`<div class="reviewline">${escapeHtml(text)}</div>`).join('');
  $('assumptions').innerHTML=(model.assumptions||[]).map(text=>`<li>${escapeHtml(text)}</li>`).join('');
  $('exportNote').textContent=incomplete?'Incomplete stock fit · downloads identify pieces without stock':'Study quantities · downloads use inches';
  takeoffDirty=false;renderSelection();updateAvailability();
}
function notice(text,bad=false){
  clearTimeout(noticeTimer);$('fileStatus').textContent=text;$('fileStatus').classList.toggle('bad',bad);$('fileStatus').hidden=false;
  $('announcement').textContent=text;noticeTimer=setTimeout(()=>$('fileStatus').hidden=true,bad?10000:5000);
}
function reportError(error){$('error').hidden=false;$('error').textContent=friendlyPlacementError(error);}
function readDesign(text){const migration=[];const project=guided?.parseImport(text,note=>migration.push(note));const next=project?.state||loadState(text,{onMigration:note=>migration.push(note)});return {next,migration,projectMetadata:project?{intent:project.intent,design:project.design}:null};}
function setMobileInspector(open){
  $('designInspector').classList.toggle('mobile-open',open);document.body.classList.toggle('controls-open',open);$('inspectorOpen').setAttribute('aria-expanded',open?'true':'false');
  $('displayControls').open=!matchMedia('(max-width:740px)').matches;
  if(open){window.scrollTo({top:0,behavior:'instant'});$('designInspector').scrollTop=0;$('inspectorClose').focus({preventScroll:true});}
  requestAnimationFrame(()=>{syncMobileStageHeight();viewer?.fit();renderPlan();});
}
function assertExport(){finishEdit();finishViewerEdit();if(errors.size||planPreview||wallGesture||!model)throw Error('Correct the input or finish the footprint draft before downloading.');}
function download(name,text,type='application/json'){
  const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  document.querySelector('.export-menu').open=false;notice(`${name} downloaded.${model.bad.length?' Quantities are incomplete; pieces without stock are identified.':''}`);
}
function exportDesign(){try{assertExport();download('sterling-shell-design.json',saveState(state));}catch(e){notice(e.message,true);}}
function exportTakeoff(kind){try{assertExport();download(kind==='csv'?'sterling-shell-pieces.csv':'sterling-shell-takeoff.json',kind==='csv'?csv(model):JSON.stringify(model,null,2),kind==='csv'?'text/csv':'application/json');}catch(e){notice(e.message,true);}}
function openTakeoff(section){if(!model)return;finishEdit();if($('efficiencyDialog').open)$('efficiencyDialog').close();if(takeoffDirty)renderTakeoff();$('takeoff').showModal();if(section)requestAnimationFrame(()=>$(section).scrollIntoView({block:'start'}));}
function applyViewerOptions(){viewer?.setOptions({seams:$('seams').checked,splines:$('splines').checked,roofVisible:$('roofVisible').checked,exploded:$('exploded').checked,section:$('section').checked?Number($('sectionPosition').value):false,selectedId:selectedSupportKind?null:selectedId,selectedSupportAssemblyId:!planVisible&&selectedSupportKind==='assembly'?selectedId:null,selectedKeepOpenZoneId:!planVisible&&selectedSupportKind==='zone'?selectedId:null,selectedExteriorSegmentId:planVisible?null:selectedExteriorSegmentId,floorMode,floorLevel});}
function applyViewerSelection(){viewer?.setOptions({selectedId:selectedSupportKind?null:selectedId,selectedSupportAssemblyId:!planVisible&&selectedSupportKind==='assembly'?selectedId:null,selectedKeepOpenZoneId:!planVisible&&selectedSupportKind==='zone'?selectedId:null,selectedExteriorSegmentId:planVisible?null:selectedExteriorSegmentId});}
function handleViewerSelection(id,metadata){
  if(candidateDisplayActive)return;
  // A plan footprint is a selectable annotation even when the matching solid
  // is hidden by an Only-slab 3D view. Its inspector selection belongs to plan.
  if(id===null&&selectedExteriorSegmentId){
    if(planVisible&&enclosureEdges(state).some(edge=>edge.id===selectedExteriorSegmentId))return;
    // Clear an unavailable 3D selection before synchronizing options, so the
    // viewer's selection-cleared callback cannot restore it recursively.
    selectedExteriorSegmentId=null;
    exteriorEditor?.render();
  }
  if(id===null&&planVisible&&selectedSupportKind&&planSupportHits.some(hit=>hit.id===selectedId&&hit.kind===selectedSupportKind))return;
  selectPiece(id,metadata);const segmentId=metadata?.exteriorSegmentId||model.pieces.find(p=>p.id===id)?.exteriorSegmentId;if(segmentId&&enclosureEdges(state).some(e=>e.id===segmentId))selectExteriorWall(segmentId,{preservePiece:true});
}
function selectExteriorWall(id,{preservePiece=false}={}){
  if(candidateDisplayActive)return;if(!finishEdit()||errors.size)return;selectedExteriorSegmentId=enclosureEdges(state).some(edge=>edge.id===id)?id:null;
  if(!preservePiece){selectedId=null;selectedSupportKind=null;renderSelection();}fillFields();applyViewerSelection();renderPlan();
}
function showExteriorPlan(){if(!finishEdit()||errors.size)return;exteriorEditing=true;showPlan(true);setFloorLevel('through:-1');setMode('edit');if(!selectedExteriorSegmentId)selectExteriorWall(enclosureEdges(state)[0]?.id);fitPlan();$('plan').focus({preventScroll:true});}
function showExterior3D(){if(!finishEdit()||errors.size)return;exteriorEditing=true;const wallId=selectedExteriorSegmentId||enclosureEdges(state)[0]?.id;setFloorLevel(null);showPlan(false);setMode('edit');selectExteriorWall(wallId);viewer?.fit();$('announcement').textContent='Exterior wall editing in 3D. Whole building is visible; drag the selected wall handle or use the wall controls.';}
function beginWallGesture(type,id,source='plan'){if(candidateDisplayActive||errors.size||!finishEdit())return false;guided?.returnPreview('wall edit');wallGesture={type,id,source,coordinateRebase:[0,0],base:clone(state),metadata:guided?.metadata,planCamera:{...planCamera},valid:true,error:null};updateAvailability();return true;}
function updateWallGesture(patch){
  if(!wallGesture)return;let proposed;try{const next=wallGesture.type==='exterior'?pushEnclosureWall(wallGesture.base,wallGesture.id,patch.offsetIn):clone(wallGesture.base);if(wallGesture.type==='interior'){const assembly=next.supportLayout.assemblies.find(a=>a.id===wallGesture.id);if(!assembly)throw Error('This interior wall is no longer available.');assembly.position=patch.position;}proposed=next;const result=createModels(next);if(wallGesture.type==='exterior'){const old=enclosureEdges(wallGesture.base).find(e=>e.id===wallGesture.id),edge=enclosureEdges(next).find(e=>e.id===wallGesture.id),index=old.perpendicularAxis==='x'?0:1,shift=old.position+patch.offsetIn*old.inwardNormal[index]-edge.position;const delta=index===0?[shift,0]:[0,shift];if(wallGesture.source!=='3d')viewer?.compensateCoordinateRebase?.(delta.map((v,i)=>v-wallGesture.coordinateRebase[i]));wallGesture.coordinateRebase=delta;planCamera.ox=wallGesture.planCamera.ox+delta[0]*planCamera.scale;planCamera.oy=wallGesture.planCamera.oy+delta[1]*planCamera.scale;}wallGesture.valid=true;wallGesture.error=null;$('error').hidden=true;adopt(next,result);}catch(error){wallGesture.valid=false;wallGesture.error=error;if(wallGesture.type==='exterior'&&(proposed||error.proposedState)){pendingExteriorState=clone(proposed||error.proposedState);pendingExteriorError=error;exteriorEditor?.render();}reportError(error);}
}
function finishWallGesture(cancel=false){if(!wallGesture)return;const gesture=wallGesture,pending=!cancel&&pendingExteriorState?clone(pendingExteriorState):null,pendingError=pendingExteriorError;wallGesture=null;if(cancel||!gesture.valid){Object.assign(planCamera,gesture.planCamera);if(gesture.source!=='3d')viewer?.compensateCoordinateRebase?.(gesture.coordinateRebase.map(v=>-v));adopt(gesture.base,createModels(gesture.base));if(!cancel&&gesture.error){pendingExteriorState=pending;pendingExteriorError=pendingError;exteriorEditor?.render();notice(`Wall move retained the previous layout: ${friendlyPlacementError(gesture.error)}`,true);}}else addHistory(gesture.base,gesture.metadata,gesture.coordinateRebase);updateAvailability();}
function onExteriorWallChange(patch,{phase}={}){if(phase==='start'){selectedExteriorSegmentId=patch.segmentId;beginWallGesture('exterior',patch.segmentId,'3d');fillFields();}else if(phase==='input')updateWallGesture(patch);else if(phase==='cancel')finishWallGesture(true);else if(phase==='end')finishWallGesture();}
function onInteriorWallChange(patch,{phase}={}){if(phase==='start')beginWallGesture('interior',patch.assemblyId,'3d');else if(phase==='input')updateWallGesture(patch);else if(phase==='cancel')finishWallGesture(true);else if(phase==='end')finishWallGesture();}
function setFloorLevel(level,requestedMode){
  const through=typeof level==='string'&&level.startsWith('through:');
  floorMode=requestedMode||(through?'through':level===null||level===''?'all':'only');
  floorLevel=floorMode==='all'?null:Number(through?level.slice(8):level);clampFloorView();
  selectedId=null;selectedSupportKind=null;cancelPlanDraft();applyViewerOptions();fillFields();renderModelInfo();renderSelection();renderPlan();updateCanvasHelp();
  $('announcement').textContent=`${floorViewLabel()} visible. Takeoff quantities cover the whole building.`;
}
function updateCanvasHelp(){$('canvasHelp').textContent=mode==='edit'?(exteriorEditing?(floorMode==='all'?'Drag the selected wall handle to push or pull. Wall length and position controls make the same changes.':'Use the wall controls, or choose Edit exterior walls in 3D for visible handles. Choose Plan to drag walls.'):'Drag a dimension handle to resize. The dimension controls make the same changes.') :mode==='pan'?'Drag to move the view · scroll or pinch to zoom · Fit view shows the whole model':'Drag to rotate · scroll or pinch to zoom · select a piece for details';}
function setMode(next){mode=next;$('planHelp').textContent=drawMode?'Drag from the origin to resize overall dimensions. The edited outline keeps its shape. Enter applies; Escape cancels.':mode==='edit'&&exteriorEditing?'Select a wall. Drag its orange handle perpendicular to the wall; arrows push or pull by the edit step. Escape restores a drag.':mode==='edit'?'Resize: drag an axis handle. Arrows use the resize step.':mode==='pan'?'Drag to move the plan. Scroll to zoom; Fit view shows the whole footprint.':'Plan: click a panel or support to inspect it. Choose Resize or Draw house footprint to change dimensions.';document.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.mode===mode?'true':'false'));viewer?.setMode(errors.size?'orbit':mode);renderPlan();updateCanvasHelp();}
function showPlan(visible,preset='iso'){
  finishEdit();const changed=planVisible!==visible;planVisible=visible;cancelPlanDraft();$('three').hidden=visible;$('plan').hidden=!visible;$('planTools').hidden=!visible;
  if(changed)applyViewerSelection();
  ['exploded','section'].forEach(id=>$(id).disabled=visible);
  document.querySelectorAll('[data-preset]').forEach(button=>button.setAttribute('aria-pressed',!visible&&button.dataset.preset===preset?'true':'false'));$('planView').setAttribute('aria-pressed',visible?'true':'false');
  if(visible){if(!planCamera.ready)fitPlan();renderPlan();}else{viewer?.setPreset(preset);}
  fillFloorView();
  updateCanvasHelp();
  updateAvailability();
}
function compensateCoordinateRebase(delta){planCamera.ox+=delta[0]*planCamera.scale;planCamera.oy+=delta[1]*planCamera.scale;viewer?.compensateCoordinateRebase?.(delta);}
function undo(){
  guided?.returnPreview('undo');finishViewerEdit();finishWallGesture(true);cancelPlanDraft();
  if(editSession){const previous=editSession.base,meta=editSession.metadataBase,rebase=editSession.coordinateRebase||[0,0];clearDrafts();if(!equal(previous,state)){redoStack.push(clone(state));redoMetadata.push(guided?.metadata||null);redoRebases.push([...rebase]);compensateCoordinateRebase(rebase.map(v=>-v));if(meta)guided?.restoreMetadata(meta);adopt(previous,createModels(previous));lastCommittedMetadata=guided?.metadata;guided?.saveDraft();notice('Previous house restored.');return;}}
  clearDrafts();const previous=undoStack.pop(),meta=undoMetadata.pop(),rebase=undoRebases.pop()||[0,0];if(previous){redoStack.push(clone(state));redoMetadata.push(guided?.metadata||null);redoRebases.push([...rebase]);compensateCoordinateRebase(rebase.map(v=>-v));if(meta)guided?.restoreMetadata(meta);adopt(previous,createModels(previous));lastCommittedMetadata=guided?.metadata;guided?.saveDraft();notice('Previous house restored.');}else{fillFields();updateAvailability();}
}
function redo(){guided?.returnPreview('redo');finishViewerEdit();finishWallGesture(true);finishEdit();cancelPlanDraft();const next=redoStack.pop(),meta=redoMetadata.pop(),rebase=redoRebases.pop()||[0,0];if(next){undoStack.push(clone(state));undoMetadata.push(guided?.metadata||null);undoRebases.push([...rebase]);compensateCoordinateRebase(rebase);clearDrafts();if(meta)guided?.restoreMetadata(meta);adopt(next,createModels(next));lastCommittedMetadata=guided?.metadata;guided?.saveDraft();notice('House edit reapplied.');}}

// The footprint editor uses a stable world transform. Fit is explicit; dimensions
// never change the scale or origin during a drag, and cancellation is reversible.
function planContext(){
  const c=$('plan'),rect=c.getBoundingClientRect();if(!rect.width||!rect.height)return null;
  const ratio=Math.min(devicePixelRatio||1,2);c.width=Math.round(rect.width*ratio);c.height=Math.round(rect.height*ratio);
  const x=c.getContext('2d');x.scale(ratio,ratio);return {x,w:rect.width,h:rect.height};
}
function fitPlan(){
  const r=$('stage').getBoundingClientRect();
  if(matchMedia('(max-width:740px)').matches){
    const roof=planSlabLevel()===null?model.pieces.filter(p=>p.application==='roof').flatMap(p=>p.polygon):[],points=[[0,0],[state.length,state.width],...roof];
    const x0=Math.min(...points.map(p=>p[0])),x1=Math.max(...points.map(p=>p[0])),y0=Math.min(...points.map(p=>p[1])),y1=Math.max(...points.map(p=>p[1]));
    const left=34,right=18,top=Math.min(56,r.height*.28),bottom=26,width=Math.max(1,r.width-left-right),height=Math.max(1,r.height-top-bottom);
    planCamera.scale=Math.max(.07,Math.min(width/(x1-x0),height/(y1-y0)));planCamera.ox=left+(width-(x1-x0)*planCamera.scale)/2-x0*planCamera.scale;planCamera.oy=top+(height-(y1-y0)*planCamera.scale)/2-y0*planCamera.scale;
  }else{
    const margin=90;planCamera.scale=Math.max(.07,Math.min((r.width-margin*2)/(state.length+96),(r.height-margin*2)/(state.width+96)));planCamera.ox=(r.width-state.length*planCamera.scale)/2;planCamera.oy=(r.height-state.width*planCamera.scale)/2;
  }
  planCamera.ready=true;renderPlan();
}
function planScreen(p){return [planCamera.ox+p[0]*planCamera.scale,planCamera.oy+p[1]*planCamera.scale];}
function planWorld(p){return [(p[0]-planCamera.ox)/planCamera.scale,(p[1]-planCamera.oy)/planCamera.scale];}
function local(event){const r=$('plan').getBoundingClientRect();return [event.clientX-r.left,event.clientY-r.top];}
function snapValue(n){const step=Number($('snap').value);return Math.round(n/step)*step;}
function pointInsidePolygon(p,polygon){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
function distanceToSegment(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
function renderSupportPlan(x,level){
  planSupportHits=[];
  if(planPreview||level!==null&&level<0)return;
  const target=level===null?'roof':level+2,layout=supportLayout(),compact=matchMedia('(max-width:740px)').matches;
  const label=id=>compact?ordinarySelectionName(id).replace('Beam line','Beam').replace('Support wall','Wall'):ordinarySelectionName(id);
  const draw=(id,kind,world,{fill,stroke,dash=[],metadata={}}={})=>{
    if(world.length<3)return;
    const points=world.map(planScreen),selected=selectedId===id&&selectedSupportKind===kind;
    x.beginPath();points.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.closePath();
    x.fillStyle=selected?'#f0ad8077':fill;x.fill();x.strokeStyle=selected?'#bc552c':stroke;x.lineWidth=selected?2.5:1.5;x.setLineDash(dash);x.stroke();x.setLineDash([]);
    const bounds=[Math.min(...world.map(p=>p[0])),Math.min(...world.map(p=>p[1])),Math.max(...world.map(p=>p[0])),Math.max(...world.map(p=>p[1]))];
    planSupportHits.push({id,kind,points,bounds,supportedFloor:target,...metadata});
  };
  const rectangle=(a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d]],conflicts=new Set((model.supports?.conflicts||[]).map(c=>c.zoneId));
  for(const zone of layout.keepOpenZones.filter(z=>z.story===supportOwnerStory(target))){
    draw(zone.id,'zone',rectangle(zone.x,zone.y,zone.x+zone.width,zone.y+zone.depth),{fill:conflicts.has(zone.id)?'#d7806844':'#64ad9b22',stroke:conflicts.has(zone.id)?'#aa4e35':'#348978',dash:[6,4]});
    const p=planScreen([zone.x,zone.y]);x.font='10px system-ui';x.textAlign='left';x.fillStyle=conflicts.has(zone.id)?'#964930':'#2e7565';x.fillText(`${compact?ordinarySelectionName(zone.id).replace('Keep-open area','Keep open'):label(zone.id)}${!compact&&zone.minHeadroomIn!==null?` · headroom ${dimension(zone.minHeadroomIn)}`:''}`,p[0]+4,p[1]+13);
  }
  const domains=[...(model.supports?.wallDomains||[]),...(model.supports?.members||[])].filter(d=>assemblyTargetMatches(d,target));
  const labelled=new Set();
  for(const domain of domains){
    const id=domain.supportAssemblyId||domain.assemblyId,fp=domain.footprint,b=domain.bounds;
    const polygon=domain.footprintPolygon?.map(p=>[p[0],p[1]])||(fp?rectangle(fp.x,fp.y,fp.x+fp.width,fp.y+fp.depth):b?rectangle(b.x0,b.y0,b.x1,b.y1):[]);
    const beam=domain.application==='beam',post=domain.application==='column';
    draw(id,'assembly',polygon,{fill:post?'#936235':beam?'#b7703677':'#a78658bb',stroke:post?'#664524':'#81562e',dash:beam?[5,3]:[],metadata:{memberId:domain.id,targetKind:domain.targetKind|| (target==='roof'?'roof':'floor'),faceId:domain.faceId||domain.surfaceId||null,worldPolygon:polygon}});
    if(!labelled.has(id)&&polygon.length){labelled.add(id);const center=polygon.reduce((c,p)=>[c[0]+p[0]/polygon.length,c[1]+p[1]/polygon.length],[0,0]),p=planScreen(center);x.font='10px system-ui';x.textAlign='center';x.fillStyle='#694926';x.fillText(compact?label(id):`${target==='roof'?'Roof':`Floor ${target}`} ${label(id).toLowerCase()}`,p[0],p[1]-7);}
  }
  if(planSupportHits.length&&!compact){x.fillStyle='#665338';x.font='11px system-ui';x.textAlign='left';x.fillText(`Actual support footprints under ${supportUnderLabel(target)} · dashed beam overhead / green keep-open area`,12,45);}
}

function renderPlan(){
  if(!model||!planVisible)return;
  const ctx=planContext();if(!ctx)return;const {x,w,h}=ctx,s=planCamera.scale;
  x.fillStyle='#f0f3eb';x.fillRect(0,0,w,h);
  let grid=12;while(grid*s<28)grid*=2;while(grid*s>100)grid/=2;
  x.strokeStyle='#dce3d5';x.lineWidth=1;
  for(let a=Math.floor(-planCamera.ox/s/grid)*grid;a<(w-planCamera.ox)/s;a+=grid){const px=planScreen([a,0])[0];x.beginPath();x.moveTo(px,0);x.lineTo(px,h);x.stroke();}
  for(let a=Math.floor(-planCamera.oy/s/grid)*grid;a<(h-planCamera.oy)/s;a+=grid){const py=planScreen([0,a])[1];x.beginPath();x.moveTo(0,py);x.lineTo(w,py);x.stroke();}
  const level=planSlabLevel();
  const next=planPreview||state,a=planScreen([0,0]),b=planScreen([next.length,next.width]),outline=effectiveEnclosure(next).map(planScreen);
  x.beginPath();outline.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.closePath();x.fillStyle=planPreview?'#f4dcb177':level===null?'#e9d7acbb':'#f6f7f177';x.fill();x.strokeStyle=planPreview?'#bd652e':'#315748';x.lineWidth=2;x.stroke();
  if(!planPreview&&level<0&&level!==null){
    x.strokeStyle='#a89572';x.lineWidth=Math.max(1,model.t*s);
    for(const piece of model.pieces.filter(p=>p.application==='wall'&&p.storyIndex===0)){
      const points=piece.polygon.map(p=>planScreen([p[0]+(piece.extrusion?.[0]||0)/2,p[1]+(piece.extrusion?.[1]||0)/2]));
      x.beginPath();points.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.stroke();
    }
  }
  const shown=shownPlanPieces();
  planVisiblePieces=[];
  if(!planPreview)for(const [index,piece] of shown.entries()){
    const points=piece.polygon.map(p=>planScreen(p));planVisiblePieces.push({id:piece.id,points});
    const pieceSelected=!selectedSupportKind&&piece.id===selectedId;
    x.beginPath();points.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.closePath();
    x.fillStyle=pieceSelected?'#e9af82':level===null?(index%2?'#d4dfc9':'#e0e7d4'):model.bad.includes(piece.id)?'#dfaa98':piece.application==='balcony'?'#87bdb6':index%2?'#c2d2d9':'#d0dce1';x.fill();
    if($('seams').checked||pieceSelected){x.strokeStyle=pieceSelected?'#c05c30':level!==null?'#758e98':'#8ca183';x.lineWidth=pieceSelected?3:1;x.stroke();}
    if(level!==null&&!matchMedia('(max-width:740px)').matches){const cx=points.reduce((n,p)=>n+p[0],0)/points.length,cy=points.reduce((n,p)=>n+p[1],0)/points.length,minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0])),minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1]));if(maxX-minX>44&&maxY-minY>22){x.textAlign='center';x.font='13px system-ui';x.fillStyle='#3b5967';x.fillText(piece.id,cx,cy+4);}}
  }
  if(!planPreview&&model.recess?.active){
    const world=(u,v)=>state.ridge==='length'?[u,v]:[v,u];
    x.strokeStyle='#966a3f';x.lineWidth=2;x.setLineDash([5,4]);
    for(const end of model.recess.ends||[]){const [v0,v1]=end.clearRecess,points=[world(end.originalPlaneU,v0),world(end.facadePlaneU,v0),world(end.facadePlaneU,v1),world(end.originalPlaneU,v1)].map(planScreen);x.beginPath();points.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.stroke();}
    x.strokeStyle='#37776f';for(const guard of model.recess.guardOutlines||[])if(level!==null&&guard.storyIndex===level){x.beginPath();guard.points.map(planScreen).forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.stroke();}x.setLineDash([]);
    x.fillStyle='#7d5a34';x.font='11px system-ui';x.textAlign='center';const U=state.ridge==='length'?state.length:state.width,V=state.ridge==='length'?state.width:state.length;
    if(!exteriorEditing){const front=planScreen(world(0,V/2)),back=planScreen(world(U,V/2));x.fillText('Front',front[0],front[1]-9);x.fillText('Back',back[0],back[1]-9);}
  }
  renderSupportPlan(x,level);
  if(!exteriorEditing&&!matchMedia('(max-width:740px)').matches){x.font='13px system-ui';x.textAlign='center';x.fillStyle='#314d3c';x.fillText(dimension(next.length),(a[0]+b[0])/2,a[1]-22);x.save();x.translate(a[0]-22,(a[1]+b[1])/2);x.rotate(-Math.PI/2);x.fillText(dimension(next.width),0,0);x.restore();}
  x.textAlign='left';x.font='11px system-ui';x.fillStyle='#718069';x.fillText(matchMedia('(max-width:740px)').matches&&planSupportHits.length?`${level===null?'Roof':`Floor ${level+2}`} plan · beams overhead · green: keep open`:`World grid ${dimension(grid)} · ${level===null?'roof projection':level<0?'ground-floor wall outline':`Floor ${level+2} slab · click a panel`}`,12,h-12);
  x.beginPath();x.arc(...a,4,0,Math.PI*2);x.fillStyle='#315748';x.fill();
  planHandles=[{key:'length',p:planScreen([next.length,next.width/2]),label:'Length'},{key:'width',p:planScreen([next.length/2,next.width]),label:'Width'},{key:'corner',p:b,label:'Both'}];
  planExteriorHits=enclosureEdges(next).map((edge,index)=>({...edge,index,screenStart:planScreen(edge.start),screenEnd:planScreen(edge.end),p:planScreen([(edge.start[0]+edge.end[0])/2,(edge.start[1]+edge.end[1])/2])}));
  if(exteriorEditing&&!drawMode){planHandles=planExteriorHits.map(edge=>({key:'wall',segmentId:edge.id,p:edge.p,label:edge.id===selectedExteriorSegmentId?`Wall ${edge.index+1} · ${dimension(edge.length)}`:''}));
    for(const edge of planExteriorHits){const selected=edge.id===selectedExteriorSegmentId;x.beginPath();x.moveTo(...edge.screenStart);x.lineTo(...edge.screenEnd);x.strokeStyle=selected?'#b95529':'#315748';x.lineWidth=selected?4:2;x.stroke();}
  }
  const interior=supportLayout().assemblies.find(item=>item.id===selectedId&&selectedSupportKind==='assembly'&&item.kind==='bearing_wall');
  if(interior&&mode==='edit'&&!drawMode){const along=(interior.start+interior.end)/2,p=interior.axis==='length'?[along,interior.position]:[interior.position,along];planHandles.push({key:'interior-wall',assemblyId:interior.id,p:planScreen(p),label:'Move wall'});}
  if(mode==='edit'||drawMode)for(const handle of planHandles){x.beginPath();x.arc(...handle.p,handle.segmentId===selectedExteriorSegmentId?10:8,0,Math.PI*2);x.fillStyle='#ba5b2d';x.fill();x.strokeStyle='#fff';x.lineWidth=2;x.stroke();if(handle.label){x.fillStyle='#894729';x.font='12px system-ui';if(handle.key==='wall'){x.textAlign='center';const half=x.measureText(handle.label).width/2;x.fillText(handle.label,Math.max(half+8,Math.min(w-half-8,handle.p[0])),handle.p[1]-17);}else{x.textAlign='left';x.fillText(handle.label,handle.p[0]+14,handle.p[1]-10);}}}
  if(drawMode){x.fillStyle='#89522c';x.font='13px system-ui';x.fillText('Fixed origin → drag to size · Enter applies · Escape cancels',12,62);}
}
function cancelPlanDraft(){if(wallGesture)finishWallGesture(true);planDrag=null;planPreview=null;drawMode=false;$('draw').setAttribute('aria-pressed','false');$('draw').textContent='Draw house footprint';setMode(mode);renderPlan();updateAvailability();}
function commitPlanDraft(){
  if(!planPreview){cancelPlanDraft();return;}
  const next=clone(planPreview);
  try{applyState(next);cancelPlanDraft();notice('Footprint applied.');}catch(e){notice(e.message,true);cancelPlanDraft();}
}
function zoomPlan(factor,point){
  const r=$('plan').getBoundingClientRect(),p=point||[r.width/2,r.height/2],world=planWorld(p);
  planCamera.scale=Math.max(.05,Math.min(20,planCamera.scale*factor));planCamera.ox=p[0]-world[0]*planCamera.scale;planCamera.oy=p[1]-world[1]*planCamera.scale;renderPlan();
}
function setupPlan(){
  const canvas=$('plan');
  canvas.addEventListener('pointerdown',event=>{
    if(!model||errors.size||candidateDisplayActive||event.button>0)return;
    const p=local(event),handle=(mode==='edit'||drawMode)?planHandles.find(a=>Math.hypot(a.p[0]-p[0],a.p[1]-p[1])<22):null;
    if(handle?.key==='wall'||handle?.key==='interior-wall'){if(handle.key==='wall')selectExteriorWall(handle.segmentId);if(!beginWallGesture(handle.key==='wall'?'exterior':'interior',handle.segmentId||handle.assemblyId))return;const edge=handle.key==='wall'?selectedExteriorEdge():null,assembly=handle.key==='interior-wall'?supportLayout().assemblies.find(a=>a.id===handle.assemblyId):null;planDrag={kind:handle.key,edge,assembly,origin:clone(planCamera),base:clone(state),p,world:planWorld(p)};}
    else if(drawMode||handle){planDrag={kind:drawMode?'draw':handle.key,origin:clone(planCamera),base:clone(state),p};planPreview=clone(state);}
    else planDrag={kind:'pan',origin:clone(planCamera),p,moved:false};
    canvas.setPointerCapture(event.pointerId);updateAvailability();
  });
  canvas.addEventListener('pointermove',event=>{
    if(!planDrag)return;const p=local(event);
    if(planDrag.kind==='pan'){if(Math.hypot(p[0]-planDrag.p[0],p[1]-planDrag.p[1])>4)planDrag.moved=true;planCamera.ox=planDrag.origin.ox+p[0]-planDrag.p[0];planCamera.oy=planDrag.origin.oy+p[1]-planDrag.p[1];}
    else if(planDrag.kind==='wall'){const world=[(p[0]-planDrag.origin.ox)/planDrag.origin.scale,(p[1]-planDrag.origin.oy)/planDrag.origin.scale],edge=planDrag.edge,index=edge.perpendicularAxis==='x'?0:1,offsetIn=snapValue((world[index]-planDrag.world[index])*edge.inwardNormal[index]);updateWallGesture({offsetIn});}
    else if(planDrag.kind==='interior-wall'){const world=planWorld(p),index=planDrag.assembly.axis==='length'?1:0,position=snapValue(planDrag.assembly.position+world[index]-planDrag.world[index]);updateWallGesture({position});}
    else{
      const world=planWorld(p),key=planDrag.kind;
      const length=key==='width'?planDrag.base.length:Math.max(48,Math.min(1200,snapValue(world[0]))),width=key==='length'?planDrag.base.width:Math.max(48,Math.min(1200,snapValue(world[1])));try{planPreview=resizeFootprint(planDrag.base,{length,width});}catch(error){notice(friendlyPlacementError(error),true);}
    }
    renderPlan();
  });
  canvas.addEventListener('pointerup',event=>{
    if(!planDrag)return;if(planDrag.kind==='wall'||planDrag.kind==='interior-wall'){finishWallGesture();planDrag=null;renderPlan();}else if(planDrag.kind!=='pan')commitPlanDraft();else{
      if(!planDrag.moved){const p=local(event),edgeHit=mode==='edit'&&exteriorEditing?planExteriorHits.find(edge=>distanceToSegment(p,edge.screenStart,edge.screenEnd)<12):null,supportHit=[...planSupportHits].reverse().find(piece=>pointInsidePolygon(p,piece.points));if(edgeHit)selectExteriorWall(edgeHit.id);else if(supportHit){supportHit.kind==='zone'?selectSupportZone(supportHit.id):selectSupportAssembly(supportHit.id);}else{const hit=[...planVisiblePieces].reverse().find(piece=>pointInsidePolygon(p,piece.points));selectPiece(hit?.id??null);}}
      planDrag=null;
    }
  });
  canvas.addEventListener('pointercancel',()=>cancelPlanDraft());
  canvas.addEventListener('wheel',event=>{event.preventDefault();if(!planDrag)zoomPlan(Math.exp(-event.deltaY*.001),local(event));},{passive:false});
  canvas.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();cancelPlanDraft();}
    if(event.key==='Enter'&&planPreview){event.preventDefault();commitPlanDraft();}
    if(mode==='edit'&&!errors.size&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
      event.preventDefault();const step=Number($('snap').value)*(event.shiftKey?10:1),next=clone(state);
      try{const edge=exteriorEditing?selectedExteriorEdge():null;if(edge){const axis=edge.perpendicularAxis,index=axis==='x'?0:1,direction=event.key==='ArrowRight'||event.key==='ArrowDown'?1:-1;if(axis==='x'&&['ArrowUp','ArrowDown'].includes(event.key)||axis==='y'&&['ArrowLeft','ArrowRight'].includes(event.key))return;stageExteriorOperation(()=>pushEnclosureWall(state,edge.id,step*direction*edge.inwardNormal[index]),{wallMove:{id:edge.id,offset:step*direction*edge.inwardNormal[index]}});}else{const delta={length:next.length,width:next.width};if(event.key==='ArrowLeft')delta.length-=step;if(event.key==='ArrowRight')delta.length+=step;if(event.key==='ArrowUp')delta.width-=step;if(event.key==='ArrowDown')delta.width+=step;applyState(resizeFootprint(state,delta));}}catch(e){notice(friendlyPlacementError(e),true);}
    }
  });
  new ResizeObserver(()=>{if(planVisible)renderPlan();}).observe($('stage'));
}

function setupEvents(){
  document.querySelectorAll('[data-field]').forEach(wireNumeric);rebuildStoryFields();
  $('supportFloor').onchange=()=>{if(!finishEdit()||errors.size){fillSupportFields();supportError(new Error('Correct or cancel the current input first.'));return;}supportFloor=$('supportFloor').value==='roof'?'roof':Number($('supportFloor').value);supportAssemblyId=null;supportZoneId=null;guided?.render();invalidateSupports('The support target changed. Compare again before applying.');fillSupportFields();renderPlan();};
  $('supportAddWall').onclick=()=>addSupport('bearing_wall');$('supportAddBeam').onclick=()=>addSupport('beam_columns');
  $('supportAddZone').onclick=()=>{let id;const old=supportZoneId;const applied=changeSupports((layout,next)=>{id=nextSupportId('open',layout);supportZoneId=id;const owner=supportOwnerStory(),rects=createSupportContext(next).occupiedDomains.filter(d=>(d.ownerStoryIndex??d.storyIndex)===owner-1).sort((a,b)=>(b.x1-b.x0)*(b.y1-b.y0)-(a.x1-a.x0)*(a.y1-a.y0)),rect=rects[0];if(!rect)throw Error('No occupied interior area is available for a keep-open rectangle.');const width=Math.min(48,(rect.x1-rect.x0)/3),depth=Math.min(48,(rect.y1-rect.y0)/3);layout.keepOpenZones.push({id,story:owner,x:rect.x0+Math.min(6,(rect.x1-rect.x0-width)/2),y:rect.y0+Math.min(6,(rect.y1-rect.y0-depth)/2),width,depth,minHeadroomIn:null});});if(applied)selectSupportZone(id);else supportZoneId=old;};
  $('supportShow').onclick=()=>{if(supportFloor==='roof'){$('roofVisible').checked=true;setFloorLevel('');}else setFloorLevel(`through:${supportFloor-2}`);viewer?.fit();if(planVisible)fitPlan();};
  $('supportCompare').onclick=compareSupports;
  $('supportCompareClose').onclick=()=>$('supportDialog').close();$('supportCompareCancel').onclick=()=>$('supportDialog').close();
  $('supportDialog').addEventListener('close',()=>{supportToken++;if(supportRestoreInspector){supportRestoreInspector=false;setMobileInspector(true);}});
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button)return;if(button.classList.contains('selection-edit'))guided?.setAdvanced(true);
    if(button.hasAttribute('data-support-select'))selectSupportAssembly(button.dataset.supportSelect);
    if(button.hasAttribute('data-support-zone-select'))selectSupportZone(button.dataset.supportZoneSelect);
    if(button.hasAttribute('data-support-delete')){const id=button.dataset.supportDelete;changeSupports(layout=>{layout.assemblies=layout.assemblies.filter(a=>a.id!==id);if(supportAssemblyId===id)supportAssemblyId=null;if(selectedSupportKind==='assembly'&&selectedId===id){selectedId=null;selectedSupportKind=null;}});}
    if(button.hasAttribute('data-support-zone-delete')){const id=button.dataset.supportZoneDelete;changeSupports(layout=>{layout.keepOpenZones=layout.keepOpenZones.filter(z=>z.id!==id);if(supportZoneId===id)supportZoneId=null;if(selectedSupportKind==='zone'&&selectedId===id){selectedId=null;selectedSupportKind=null;}});}
    if(button.hasAttribute('data-support-delete-post')){const id=button.dataset.supportDeletePost;changeSupports((layout,next)=>{const assembly=supportAssembly(next);if(assembly)assembly.columns=assembly.columns.filter(p=>p.id!==id);});}
    if(button.id==='supportAddPost')changeSupports((layout,next)=>{const assembly=supportAssembly(next);if(assembly?.kind==='beam_columns')assembly.columns.push({id:nextSupportId('post',layout),at:(assembly.start+assembly.end)/2,material:assembly.beam.material,width:6,depth:6});});
    if(button.hasAttribute('data-support-apply'))applySupportCandidate(Number(button.dataset.supportApply));
  });
  $('supportGroup').addEventListener('change',event=>{
    const input=event.target;
    if(input.id==='supportAxis')changeSupports((layout,next)=>{const assembly=supportAssembly(next);if(!assembly)return;const oldStart=assembly.start,oldEnd=assembly.end,seed=supportSeed(assembly.kind,next,assembly.supportedFloor,input.value);Object.assign(assembly,seed);assembly.columns?.forEach(p=>{const half=(assembly.axis==='length'?p.width:p.depth)/2;p.at=Math.max(assembly.start+half,Math.min(assembly.end-half,assembly.start+(p.at-oldStart)/(oldEnd-oldStart)*(assembly.end-assembly.start)));});});
    if(input.id==='supportWallLayup')changeSupports((layout,next)=>{const assembly=supportAssembly(next);if(assembly)assembly.layup=input.value;});
    if(input.hasAttribute('data-support-material'))changeSupports((layout,next)=>{const assembly=supportAssembly(next);if(input.id==='supportBeamMaterial'&&assembly?.beam)assembly.beam.material=input.value;else if(assembly?.columns?.[Number(input.dataset.postIndex)])assembly.columns[Number(input.dataset.postIndex)].material=input.value;});
  });
  $('three').addEventListener('pointerdown',()=>{viewerPointerActive=true;viewerPointerBase=clone(state);},{capture:true});
  const viewerPointerEnd=()=>{viewerPointerActive=false;queueMicrotask(()=>{finishViewerEdit();viewerPointerBase=null;});};
  $('three').addEventListener('pointerup',viewerPointerEnd,{capture:true});
  $('three').addEventListener('pointercancel',viewerPointerEnd,{capture:true});
  document.querySelectorAll('[data-preset]').forEach(button=>button.onclick=()=>showPlan(false,button.dataset.preset));
  document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>setMode(button.dataset.mode));
  $('planView').onclick=()=>showPlan(true);$('resetView').onclick=()=>planVisible?fitPlan():viewer?.fit();
  $('floorView').onchange=()=>setFloorLevel($('floorView').value);
  for(const end of ['front','back']){
    const prefix='recess'+(end==='front'?'Front':'Back');
    $(prefix+'Enabled').onchange=()=>{const enabled=$(prefix+'Enabled').checked;changeRecess(end,next=>{
      const U=next.ridge==='length'?next.length:next.width,t=model.t,other=next.recess[end==='front'?'back':'front'];
      next.recess[end]=enabled?{depth:Math.min(36,(U-2*t-(other?.depth||0))/3),segment:null,balconyFloor:null,accessRequired:true}:null;
    });};
    $(prefix+'Mode').onchange=()=>{const partial=$(prefix+'Mode').value==='partial';changeRecess(end,next=>{const V=next.ridge==='length'?next.width:next.length;next.recess[end].segment=partial?{start:V/4,width:V/2}:null;});};
    $(prefix+'Balcony').onchange=()=>{const value=$(prefix+'Balcony').value;changeRecess(end,next=>{next.recess[end].balconyFloor=value===''?null:Number(value);});};
  }
  $('efficiencyOpen').onclick=openEfficiency;$('efficiencyRun').onclick=runEfficiency;
  ['efficiencyDelta','efficiencyArea'].forEach(id=>$(id).onchange=()=>invalidateEfficiency('Search limits changed. Compare again before applying.'));
  $('efficiencyClose').onclick=()=>$('efficiencyDialog').close();$('efficiencyCancel').onclick=()=>$('efficiencyDialog').close();
  $('efficiencyDialog').addEventListener('click',event=>{const button=event.target.closest('[data-efficiency-apply]');if(button)applyEfficiency(Number(button.dataset.efficiencyApply));});
  $('efficiencyDialog').addEventListener('close',()=>{efficiencyToken++;$('efficiencyRun').textContent='Compare nearby dimensions';updateAvailability();if(efficiencyRestoreInspector){efficiencyRestoreInspector=false;setMobileInspector(true);}});
  $('zoomIn').onclick=()=>planVisible?zoomPlan(1.25):viewer?.zoom(1.25);$('zoomOut').onclick=()=>planVisible?zoomPlan(.8):viewer?.zoom(.8);
  for(const id of ['seams','splines','roofVisible','exploded','section'])$(id).onchange=()=>{applyViewerOptions();fillFloorView();renderPlan();updateAvailability();};
  let mobileLayout=matchMedia('(max-width:740px)').matches;$('displayControls').open=!mobileLayout;
  const layoutChange=()=>{const mobile=matchMedia('(max-width:740px)').matches;if(mobile!==mobileLayout||!mobile)$('displayControls').open=!mobile;mobileLayout=mobile;scheduleMobileStageHeight();};
  window.addEventListener('resize',layoutChange);new ResizeObserver(scheduleMobileStageHeight).observe(document.querySelector('.edit-toolbar'));new ResizeObserver(scheduleMobileStageHeight).observe($('floorToolbar'));
  $('sectionPosition').oninput=()=>{$('sectionValue').textContent=`${Math.round(Number($('sectionPosition').value)*100)}%`;applyViewerOptions();};
  $('units').onchange=()=>{
    if(!finishEdit()||errors.size){$('units').value=units;notice('Correct or cancel the current edit before changing units.',true);return;}
    units=$('units').value;fillFields();renderModelInfo();renderSelection();renderPlan();takeoffDirty=true;if($('takeoff').open)renderTakeoff();guided?.onPhysicalChanged();if(efficiencyResult)renderEfficiency();if(supportCandidates.length)renderSupportCandidates();
  };
  for(const key of ['roof','ridge','wallPly','roofPly','floorPly','floorAxis','joint'])$(key).onchange=()=>{
    const value=$(key).value;finishEdit();finishViewerEdit();
    if(errors.size){fillFields();notice('Correct or cancel the current input first.',true);return;}
    const next=clone(state);next[key]=value;
    if(key==='roof'){if(state.pitch>0)lastPitch=state.pitch;next.pitch=value==='flat'?0:state.roof==='flat'?lastPitch:state.pitch;}
    try{applyState(next);}catch(e){fillFields();notice(e.message,true);}
  };
  $('stories').onchange=()=>{
    const count=Number($('stories').value);finishEdit();finishViewerEdit();if(errors.size){fillFields();notice('Correct or cancel the current input first.',true);return;}
    const next=clone(state);next.storyHeights=Array.from({length:count},(_,i)=>state.storyHeights[i]??state.storyHeights.at(-1));
    try{applyState(next);}catch(e){fillFields();notice(e.message,true);}
  };
  $('undo').onclick=undo;$('redo').onclick=redo;$('clearSelection').onclick=()=>selectPiece(null);
  $('inspectorOpen').onclick=()=>setMobileInspector(true);$('inspectorClose').onclick=()=>setMobileInspector(false);
  $('draw').onclick=()=>{if(errors.size){notice('Correct the input before drawing.',true);return;}if(drawMode){cancelPlanDraft();return;}drawMode=true;setMode('edit');$('draw').setAttribute('aria-pressed','true');$('draw').textContent='Cancel drawing';$('plan').focus();renderPlan();};
  $('snap').onchange=renderPlan;$('save').onclick=exportDesign;
  $('exportJson').onclick=()=>exportTakeoff('json');$('exportCsv').onclick=()=>exportTakeoff('csv');$('drawerJson').onclick=()=>exportTakeoff('json');$('drawerCsv').onclick=()=>exportTakeoff('csv');
  $('load').onclick=()=>$('file').click();$('file').onchange=async()=>{
    const file=$('file').files[0];if(!file)return;
    try{finishViewerEdit();const {next,migration,projectMetadata}=readDesign(await file.text());applyState(next,{fit:true,projectMetadata});notice(`Imported ${file.name}.${migration.length?' '+migration.join(' '):''}`);}catch(e){notice(`Import failed: ${e.message} Current design retained.`,true);}
    finally{$('file').value='';}
  };
  $('takeoffOpen').onclick=()=>openTakeoff();$('fitStatus').onclick=()=>openTakeoff('failedSection');$('takeoffClose').onclick=()=>$('takeoff').close();
  $('takeoff').addEventListener('click',event=>{if(event.target===$('takeoff')){const r=$('takeoff').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)$('takeoff').close();}});
  $('takeoff').addEventListener('click',event=>{const target=event.target.closest('[data-piece]');if(target)selectPiece(target.dataset.piece);});
  $('takeoff').addEventListener('keydown',event=>{const target=event.target.closest('svg [data-piece]');if(target&&['Enter',' '].includes(event.key)){event.preventDefault();selectPiece(target.dataset.piece);}});
  document.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();event.shiftKey?redo():undo();}
    if(event.key==='Escape'&&drawMode){event.preventDefault();cancelPlanDraft();}
  });setupPlan();
}
function exposeHooks(){
  window.shellStudy={
    get state(){return clone(state);},get model(){return model;},get solids(){return solids;},get view(){return viewer?.getState()||{engine:'plan',mode,planVisible,...planCamera};},
    get handles(){return viewer?.getState()?.handles||[];},get planFrame(){return {...planCamera};},get errors(){return Object.fromEntries(errors);},get displayUnits(){return units;},
    get efficiencyResult(){return efficiencyResult?clone(efficiencyResult):null;},get floorLevel(){return floorLevel;},get floorMode(){return floorMode;},get planVisiblePieces(){return shownPlanPieces().map(p=>p.id);},get planSlabLevel(){return planSlabLevel();},get effectiveRoofVisible(){return effectiveRoofVisible();},get recess(){return clone(model?.recess||{active:false,ends:[]});},
    get project(){return guided?.project;},get intent(){return guided?.intent;},get design(){return guided?.design;},get workflow(){return guided?.workflow;},get preview(){return guided?.preview||{active:false};},get draftStatus(){return guided?.draftStatus;},get combinedResult(){return guided?.result;},get combinedStatus(){return guided?.combinedStatus;},get advanced(){return guided?.advanced;},
    get supportLayout(){return clone(supportLayout());},get supportCandidates(){return clone(supportCandidates);},get supportFloor(){return supportFloor;},get planSupportFootprints(){return clone(planSupportHits);},get supportSelection(){return {assemblyId:supportAssemblyId,zoneId:supportZoneId,kind:selectedSupportKind,selectedId};},
    get footprint(){return clone(state.footprint??null);},get exteriorWalls(){return clone(enclosureEdges(state));},get selectedExteriorSegmentId(){return selectedExteriorSegmentId;},get footprintAreaIn2(){return footprintAreaIn2(state);},get planExteriorWalls(){return clone(planExteriorHits);},get planHandles(){return clone(planHandles);},get wallEdit(){return wallGesture?{active:true,type:wallGesture.type,valid:wallGesture.valid}: {active:false};},
    setState(s){finishViewerEdit();return applyState(clone(s));},save(){assertExport();return saveState(state);},load(text){finishViewerEdit();const {next,migration,projectMetadata}=readDesign(text);const result=applyState(next,{fit:true,projectMetadata});if(migration.length)notice(migration.join(' '));return result;},csv(){assertExport();return csv(model);},
    pickAt(x,y){return viewer?.pickAt(x,y)??null;},pickDetailsAt(x,y){return viewer?.pickDetailsAt(x,y)??null;},setViewOptions(patch){viewer?.setOptions(patch);},setPreset(preset){showPlan(false,preset);},
    setFloorLevel(level,viewMode){setFloorLevel(level,viewMode);},openEfficiency(){openEfficiency();},compareSupports(){return compareSupports();},recommendApply(index){return applySupportCandidate(index);},
  };
}
async function start(){
  setupEvents();updateAvailability();
  try{
    const responses=await Promise.all([fetch('/data/panels.json'),fetch('/visualizer/joints.json')]);
    if(responses.some(r=>!r.ok))throw Error('Catalog or joint rules could not be loaded.');
    const [panelData,jointData]=await Promise.all(responses.map(r=>r.json()));catalog=panelData.records;joints=jointData;
    const layups=[...new Set(catalog.map(p=>p.layup))];document.querySelectorAll('.ply-select').forEach(select=>select.innerHTML=layups.map(layup=>{const p=catalog.find(c=>c.layup===layup);return `<option value="${escapeHtml(layup)}">${p.plies}-ply · ${escapeHtml(smallDimension(p.thickness_in))}</option>`;}).join(''));
    guided=createGuidedWorkflow({
      getState:()=>clone(state),getModel:()=>model,getSolids:()=>solids,isValid:()=>!!model&&!errors.size&&!planPreview&&!wallGesture,getFootprintArea:()=>footprintAreaIn2(state),renderExteriorEditor:()=>exteriorEditor?.render(),showExteriorPlan,
      savePhysical:saveState,loadPhysical:loadState,validatePhysical:validate,summaryDimension:value=>units==='feet'?formatArchitectural(Math.round(value*8)/8,{precision:3}):dimension(value),volume,
      finishEdits:()=>{finishViewerEdit();return finishEdit()&&!errors.size;},recordMetadataChange:before=>addHistory(clone(state),before),replaceLastHistoryMetadata:before=>{if(undoMetadata.length)undoMetadata[undoMetadata.length-1]=clone(before);},
      commitPhysical:(next,options)=>applyState(next,{...options,fit:true}),restoreProject:(project,workflow)=>applyState(project.state,{projectMetadata:{intent:project.intent,design:project.design,workflow},fit:true}),
      setFloors:count=>{$('stories').value=String(count);$('stories').dispatchEvent(new Event('change'));if(state.storyHeights.length!==count)throw Error($('error').textContent||'Resolve the current balcony or support targets before reducing floors.');},
      setRoof:roof=>{$('roof').value=roof;$('roof').dispatchEvent(new Event('change'));if(state.roof!==roof)throw Error($('error').textContent||'The roof could not change. Review the placement message.');},
      computeCombined:async(next,intent,options)=>{const {compareCombinedDesign}=await import('./combined-design.mjs');return compareCombinedDesign(next,catalog,joints,{...options,intent,maxCandidates:3,evaluateState:value=>createModels(value)});},
      capturePreview:()=>({viewer:viewer?.captureDisplayState?.()||null,planVisible,mode,planCamera:{...planCamera}}),
      showPreview:(next,nextModel,nextSolids)=>{showPlan(false);const result=nextModel&&nextSolids?{model:nextModel,solids:nextSolids}:createModels(next);viewer?.setDisplayModel?.(result.model,result.solids,{options:{floorMode:'all',floorLevel:null,roofVisible:false,section:.5,highlightedSupportAssemblyIds:next.supportLayout.assemblies.map(a=>a.id)},fit:true});$('sizeLabel').textContent=`Proposal: ${dimension(next.length)} × ${dimension(next.width)} · ${next.storyHeights.length} occupied floors`;$('fitStatus').textContent=result.model.bad.length?`Proposal: ${result.model.bad.length} pieces need stock review`:`Proposal: ${result.model.stocks.length} CLT stock panels`;$('fitStatus').classList.toggle('bad',result.model.bad.length>0);$('geometryStatus').textContent='Proposal preview · your house is unchanged';$('fitStatus').disabled=true;$('takeoffOpen').disabled=true;},
      restorePreview:viewState=>{if(viewState){Object.assign(planCamera,viewState.planCamera);showPlan(viewState.planVisible);viewer?.setDisplayModel?.(model,solids,{viewState:viewState.viewer});}else viewer?.setDisplayModel?.(model,solids);applyViewerOptions();renderModelInfo();renderPlan();updateAvailability();},onPreviewChanged:active=>{candidateDisplayActive=active;viewer?.setMode(active?'orbit':mode);},
      drawRectangle:()=>{showPlan(true);setMode('edit');$('draw').click();},showSupports:()=>{showPlan(true);setMode('orbit');$('supportShow').click();fitPlan();},openSupportEditor:()=>{$('supportGroup').open=true;setMobileInspector(true);$('supportGroup').scrollIntoView({block:'start'});},
      removeSupportsForShape,
      openInspector:()=>{if(matchMedia('(max-width:740px)').matches)setMobileInspector(true);},openTakeoff:()=>openTakeoff(),download,resize:scheduleMobileStageHeight,
    });
    exteriorEditor=createExteriorEditor({host:$('layoutDesigner'),getState:()=>clone(state),getEdges:()=>enclosureEdges(state),getRawEdge:()=>footprintEdges(state).find(edge=>edge.id===selectedExteriorEdge()?.editableFootprintWallId),getSelectedId:()=>selectedExteriorSegmentId,selectEdge:selectExteriorWall,formatInput:value=>formatInput(value),formatDimension:dimension,getUnits:unitLabel,parseInput:text=>parseInput(text,'length'),wireField:wireNumeric,editingReady:()=>footprintEditingReady,getPending:()=>pendingExteriorState?{length:pendingExteriorState.length,width:pendingExteriorState.width,message:friendlyPlacementError(pendingExteriorError),supportConflict:pendingExteriorError?.placementKind==='support'||/Support /i.test(pendingExteriorError?.message||'')}:null,removeAndApply:applyPendingExteriorWithoutSupports,cancelPending:()=>{pendingExteriorState=null;pendingExteriorError=null;if(editSession){const previous=editSession.base;clearDrafts();adopt(previous,createModels(previous));}exteriorEditor?.render();},isValid:()=>!!model&&!errors.size&&!wallGesture&&!planPreview,finishEdits:finishEdit,getEditStep:()=>Number($('snap').value),showPlan:showExteriorPlan,show3D:showExterior3D,onPreset:kind=>stageExteriorOperation(()=>footprintPreset(state,kind),{fit:true}),onPush:(id,offset)=>stageExteriorOperation(()=>pushEnclosureWall(state,id,offset),{wallMove:{id,offset}}),onStep:(id,spec)=>stageExteriorOperation(()=>addFootprintStep(state,enclosureEdges(state).find(edge=>edge.id===id)?.editableFootprintWallId,spec),{fit:true}),openSupports:()=>{guided.setAdvanced(true);$('supportGroup').open=true;setMobileInspector(true);$('supportGroup').scrollIntoView({block:'start'});}});
    const recovered=guided.recover();if(recovered.project){try{createModels(recovered.project.state);state=clone(recovered.project.state);guided.restoreMetadata({...recovered.project,workflow:recovered.workflow});}catch(error){guided.markRecoveryFailure(error);notice(`Recovered draft could not be rebuilt: ${error.message}. The starter is shown; download remains available.`,true);}}
    adopt(state,createModels(state));lastCommittedMetadata=guided.metadata;guided.initialize();exposeHooks();
    try{
      viewer=await createViewer($('three'),{onSelect:handleViewerSelection,onError:reportError,onExteriorWallChange,onInteriorWallChange,onDimensionChange:patch=>{
        if(errors.size)return;if(!viewerEdit){finishEdit();viewerEdit=clone(viewerPointerBase||state);viewerMetadataBase=guided?.metadata;}
        try{const next=patch.footprint!==undefined?{...clone(state),...clone(patch)}:Object.assign(resizeFootprint(state,{length:patch.length??state.length,width:patch.width??state.width}),clone(patch));adopt(next,createModels(next));clearTimeout(viewerEditTimer);if(!viewerPointerActive)viewerEditTimer=setTimeout(finishViewerEdit,350);}catch(e){reportError(e);}
      }});
      viewer.setModel(model,solids);applyViewerOptions();viewer.setMode(mode);viewer.fit();
    }catch(e){reportError(new Error('3D could not start. The world-grid plan, numeric controls and takeoff remain available.'));showPlan(true);}
    renderTakeoff();updateAvailability();
  }catch(e){$('loading').textContent='Workbench could not load. Refresh after the data or model issue is resolved.';reportError(e);}
}
await start();
