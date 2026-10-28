import {createBuilderProject,getFloor,getFloorSupports,builderSupportLevel,polygonAreaFt2,parseBuilderProject,serializeBuilderProject,builderSignature,applyBuilderCommand,addMissingStairs,wallFinish} from './builder-model.mjs';
import {createBuilderSession} from './builder-session.mjs';
import {createBuilderCanvas} from './builder-canvas.mjs';
import {createBuilderStore} from './builder-store.mjs';
import {createRecommendationSession,compareBuilderProjects,isBuilderProposalCurrent,selectBuilderAutoCorrection} from './builder-assist.mjs';
import {formatArchitectural,formatArchitecturalInput,formatFeetInches,parseArchitectural,parseInches} from './units.mjs';
import {resizeFootprint,footprintPreset,effectiveEnclosure,enclosureEdges,setEnclosureWallLength,addFootprintStep,shellAtLevel} from './footprint.mjs';
// Floor area of each floor (a setback that starts higher up leaves the floors below it whole), and their total.
const floorAreaFt2=(s,level)=>polygonAreaFt2(effectiveEnclosure(shellAtLevel(s,level)));
const totalAreaFt2=s=>s.storyHeights.reduce((n,_,i)=>n+floorAreaFt2(s,i+1),0);
import {defaults} from './model.mjs';
import {conciseBuilderFeedback} from './builder-feedback.mjs';
import {holdsFor,releaseAndRun,describeHold,holdVerb} from './builder-holds.mjs';
import {designIssues,accessDoors,addAccessDoors,roomChanges} from './builder-notices.mjs';
import {buildBuilderProject} from './builder-build.mjs';
import {autoBuild,defaultLoads,loadsFor,longestPublishedSpanIn} from './builder-autobuild.mjs';
import {openingStyleTiles} from './builder-opening-card.mjs';
import {openingsBuilderHTML} from './builder-openings-view.mjs';
import {styleInfo,styleName,styleShort,openingStyle} from './opening-styles.mjs';
import {beamOptions,sizeForPosts,freshSupportId,beamWallPlan,sizedDrawnBeam,supportCarries,supportReach,postsClearOfStairs,drawnBeamWords,stairwellOnLine,beamStairCheck,beamStairConflict} from './builder-beams.mjs';
import {sizeSupports,BEAM_HEADROOM_IN} from './builder-sizing.mjs';
import {GLULAM,DEFLECTION} from './beam-sizing.mjs';
import {resizeHouse,resizeFromWallPush,changeShell,fitShape} from './builder-resize.mjs';
import {starters,starterProject} from './builder-starters.mjs';
import {setExposedUse,openTops} from './floor-outlines.mjs';
import {porchSpec,outlineSetbacks,outlineSetbacksForStories} from './porch-outlines.mjs';
import {ROOM_USES} from './builder-model.mjs';
import {stairGeometry,autoPlaceStair,fitStairNear,reshapedStair,reversedStair,turnedStair,stairShapeProblem,straightCeilingIn,STAIR_SHAPES} from './builder-stairs.mjs';
import {applySliderPatch,withSupportsFrom,sliderSpec,sliderSpecs,endLength,withoutAutoSupports} from './builder-sliders.mjs';
import {roofWingLayout} from './roof-wings.mjs';
import {roofFramingCardHTML,roofPostWallHTML,roofPostCommand} from './builder-roof-posts-ui.mjs';
import {roofWingsHTML,roofWingWords,roofWingNote} from './builder-roof-wings-ui.mjs';
import {sliderGuidance} from './builder-guidance.mjs';
import {priceTable,estimateBuilt} from './builder-pricing.mjs';
import {objectPrice,objectPriceHTML} from './builder-pricing-objects.mjs';
import {priceLineHTML,priceNoteHTML,priceSectionHTML,priceBreakdownHTML,priceCompactHTML} from './builder-pricing-ui.mjs';
import {lookOf,lookWith,describeLook} from './builder-look.mjs';
import {lookFeatures,finishQuantities} from './builder-look-parts.mjs';
import {lookStepHTML,finishesHTML} from './builder-look-ui.mjs';
import {beamAlongEdge} from './builder-wall-beams.mjs';

// Approximate prices from public online sources (data/pricing-approx.json). If the file is missing the app simply shows no price.
let priceData=null;
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const copy=value=>structuredClone(value),num=(n,d=1)=>Number.isFinite(n)?n.toLocaleString(undefined,{maximumFractionDigits:d}):'Unavailable';
const types={framed:'Stud wall',clt:'CLT wall'};
const toolHelp={select:'Click a room or wall to change it · drag walls to move them',house:'Middle-drag to pan · Shift + middle-drag to orbit · scroll to zoom',room:'Drag corner to corner to draw four walls · Esc cancels',wall:'Drag along the floor to draw a wall · a wall across a room splits it',beam:'Drag to draw a beam that holds up the floor or roof above · Esc stops',stair:'Click where the stair should go',column:'Click to place a column',zone:'Drag across the floor to keep an area free of posts and walls',door:'Click a wall to put a door in it',double_door:'Click a wall to put a double door in it',window:'Click a wall to put a window in it',orbit:'Drag to orbit · O again to stop',pan:'Drag to pan · H again to stop'};
const toolIntro={door:'Point at a wall: the door shows where it will go, how far it is from each end, and which way it swings. The side of the wall you point from is the room it opens into. Click to place it.',double_door:'Point at a wall: the double door shows where it will go and how far it is from each end. Click to place it.',garage_door:'Point at an outside wall on the ground floor: the garage door shows where it will go. Click to place it, then pick its width and height.',window:'Point at a wall: the window shows where it will go and how far it is from each end. Click to place it.',room:'Drag from one corner to the opposite corner to draw four walls at once. Any space your walls close in is a room you can name.',wall:'Drag along the floor to draw a wall. A wall across a room splits it in two.',beam:'Drag where you want a beam. It holds up the floor above (or the roof, on the top floor), stops at the outside walls, and gets posts only where its ends rest on nothing. Panel ends overhead show where support is needed.',column:'Click inside the house to place a column.',zone:'Drag across the floor to mark an area where no posts or walls may go, such as a garage bay.'};
let catalog,joints,session,canvas,store,storageAvailable=true,selection=null,level=1,tool='select',units='feet',drawer=null;
let worker=null,analysisTimer=null,attentionTimer=null,analysisId=0,analysis=null,analysisBusy=false,analysisError='',comparison=null,comparisonView='baseline',inspection='house';
const navTools=['select','orbit','pan'];
let lastPointer=null,menuOpen=false,detailsOpen=false;
// An edit held back by a pin (a room that keeps its size, a wall set by hand): shown in the object's menu with a one-click way through.
let hold=null,pinCache=null,summaryOpen=false;
// Receipts: one per edit, with Undo, queued rather than replaced. History: a label for every Undo step.
let receipt=null,receiptLog=[],pendingNotes=[],historyLabels=[],editLabel='',noticeCache=null,noticesOpen=false,roomTypeOpen=false,buildTab='decisions',placed=0,cutaway=null,contextTarget=null,confirmRestore=null;
// An imported file keeps the construction saved in it until a builder lets the app decide; this browser's own drafts are always re-solved.
let keepSavedConstruction=false;
// The fix offered when a beam was refused over a stair (builder-beams.mjs beamStairCheck), run by the receipt's button.
let pendingStairFix=null;
// In the Rooms step the app's supports wait for the owner (user direction, 2026-10-05): edits there neither remove nor
// re-plan them, so beams can be placed by hand before the plan works. "Plan supports" runs the planner as its own Undo
// step; an edit in any other step plans again as usual.
let supportsPaused=false,applyingSolve=false,solveAsStep=false;
const holdingSupports=()=>category==='rooms';
let rangeTimer=0,category='size',expertOpen=false,spanTables=null,solveWorker=null,solveTimer=0,solveId=0,solveBusy=false,solveResult=null,solveError='',pendingSolve=null,changedKeys=[],sweepWorker=null,sweepId=0,sweeps={},preview=null,previewFrame=0,previewPending=null,autoNote=null;
let attention=createRecommendationSession(),suggestion=null,suggestionKey='',viewportFrame=0,viewportKey='';
let liveProposal=null,recentEdit=null,pendingCorrection=null,automaticLayout=false,activity='',axisTouched=false,concernIds=[],focusedIds=[],requestedContextKey='',errorTimer=null,showLimits=false,stockRepair=null;
// Homeowner view by default; builders switch it on from the File menu. It is remembered per browser.
let exactOpen=false,builderView=false,toastTimer=0,lastCameraMove=0,homeView=null,revealTimer=0,solveFailed=false;
try{builderView=localStorage.getItem('sterling-builder-view')==='1';}catch{}
const current=()=>session.getState(),project=()=>current().project,floor=()=>getFloor(project(),level);
const dim=n=>formatFeetInches(n);
const inputDim=n=>units==='inches'?String(n):formatArchitecturalInput(n);
const readDim=v=>units==='inches'?parseInches(v):parseArchitectural(v);
const nValue=(form,key)=>{const raw=form.elements.namedItem(key)?.value;if(raw===undefined||raw.trim()===''||!Number.isFinite(Number(raw)))throw Error('Enter a number for '+key+'.');return Number(raw);};
const dValue=(form,key)=>readDim(form.elements.namedItem(key).value);
const input=(name,label,value,extra='')=>'<label>'+esc(label)+'<input name="'+esc(name)+'" value="'+esc(value)+'" '+extra+'></label>';
const field=(name,label,value)=>input(name,label,inputDim(value),'autocomplete="off"');
const select=(name,label,values,value)=>'<label>'+esc(label)+'<select name="'+name+'">'+Object.entries(values).map(([v,t])=>'<option value="'+esc(v)+'"'+(String(value)===v?' selected':'')+'>'+esc(t)+'</option>').join('')+'</select></label>';
const checkbox=(name,label,checked)=>'<label class="check"><input type="checkbox" name="'+name+'"'+(checked?' checked':'')+'>'+esc(label)+'</label>';
const submit=(label='Apply changes')=>'<button class="primary" type="submit">'+label+'</button>';
const action=(name,label,extra='')=>'<button type="button" data-action="'+name+'" '+extra+'>'+label+'</button>';
const unitHelp=()=>'<p class="field-help">'+(units==='feet'?'Bare numbers mean feet. You can also enter 8\' 6 1/2" or 102.5 in.':'Bare numbers mean inches. Feet and inch notation also works.')+'</p>';
function announce(text){$('announcement').textContent=text;}
const humanFailure=message=>conciseBuilderFeedback(message,session?project():null);
// Messages stay until the person dismisses them or makes another change. Engine wording never reaches the homeowner.
const engineWords=/\b(?:wall|room|zone|column|opening)-\d+\b|coverage|boundary|membership|enclosure|null|undefined|automatic construction|legacy|identity|lineage|segment|polygon|counterclockwise/i;
function plainFailure(raw){const text=humanFailure(raw);return engineWords.test(text)?'That change doesn’t fit this house. Try a smaller change, or Undo.':text;}
function error(e,title='That change didn’t work'){clearTimeout(errorTimer);const raw=e?.message??String(e);$('errorTitle').textContent=title;$('errorText').textContent=plainFailure(raw);$('errorOriginal').textContent=raw;$('errorDetails').open=false;$('errorBanner').hidden=false;hideToast();announce($('errorText').textContent);}
// Receipts: what an edit did, in one line, with Undo. Anything the app does as a result of the same
// edit (rooms joined, posts added, a steeper roof) joins that receipt instead of replacing it.
// A receipt pauses while the pointer is on it and is kept in History after it goes.
function toast(text,{undo=true,action=null,followUp=false}={}){
 const open=receipt&&!$('toast').hidden;
 if(followUp&&open){receipt.parts=[...new Set([...receipt.parts,text])];receipt.undo=receipt.undo||undo;receipt.action=receipt.action??action;}
 else receipt={parts:[text],undo,action,at:Date.now()};
 receiptLog=[{text:receipt.parts.join(' · '),at:receipt.at},...receiptLog.filter(r=>r.at!==receipt.at)].slice(0,5);
 renderReceipt();announce(text);
}
function renderReceipt(){
 const el=$('toast'),r=receipt;if(!r){el.hidden=true;return;}
 const ms=r.action?8000:5500;clearTimeout(toastTimer);
 el.innerHTML='<span>'+esc(r.parts.join(' · '))+'</span>'+(r.action?'<button type="button" data-action="'+esc(r.action.name)+'">'+esc(r.action.label)+'</button>':'')+(r.undo?'<button type="button" data-action="toast-undo">Undo</button>':'')+'<i class="toast-timer" style="animation-duration:'+ms+'ms"></i>';
 el.hidden=false;toastTimer=setTimeout(hideToast,ms);
}
function hideToast(){clearTimeout(toastTimer);$('toast').hidden=true;receipt=null;}
function guard(fn){try{return fn();}catch(e){error(e);}}
const plain=value=>String(value??'').replaceAll('NOT_EVALUATED','Engineering review needed').replaceAll('UNASSIGNED','No stock assigned').replaceAll('generic_timber','generic timber').replaceAll('down_slope','Down the roof slope').replaceAll('roof_profile','Along the roof profile');
const partNames={wall:'Wall panel',gable:'Gable panel',roof:'Roof panel',floor:'Floor panel',balcony:'Balcony panel',bearing_wall:'CLT bearing wall',beam:'Beam',column:'Post',spline:'Plywood spline',guard:'Balcony guard requirement'};
function partObject(id){const b=current().built;return b.model.pieces.find(p=>p.id===id)??b.model.supports?.members.find(p=>p.id===id)??b.solids.parts.find(p=>p.id===id||p.pieceId===id)??b.solids.outlines?.find(p=>p.id===id)??b.model.seams?.find(p=>p.id===id)??b.model.partitionConnections?.find(p=>p.id===id)??null;}
function object(){
 if(!selection)return null;
 if(selection.kind==='support')return project().shell.supportLayout.assemblies.find(o=>o.id===selection.id)??null;
 if(selection.kind==='part')return partObject(selection.id);
 const k={wall:'walls',exterior:'walls',room:'rooms',column:'columns',zone:'zones',opening:'openings',stair:'stairs'}[selection.kind];return project().architecture.floors.find(f=>f.level===(selection.level??level))?.[k]?.find(o=>o.id===selection.id)??null;
}
// The selection card shows whenever something is selected or a drawing tool is active; the panel order below it is always visible.
function setInspector(){if(session){renderInspector();renderRecommendation();}}
function selectObject(next,{focus=false}={}){
 if(next?.id!==hold?.id)clearHold();
 if(next?.id!==selection?.id)roomTypeOpen=false;
 selection=next;menuOpen=Boolean(next);detailsOpen=false;if(next&&next.kind!=='part'&&next.level!==level){level=next.level;canvas.setFloor(level,{lowerContext:$('lowerContext').checked});renderLevelTabs();}
 if(focus)canvas.focusSelection(next);else canvas.setSelection(next);
 renderInspector();updateViewLabel();focusedIds=next?[next.id]:[];refreshSpatial();renderRecommendation();ensureFocusedAnalysis();
}
function locateObject(id){
 for(const f of project().architecture.floors)for(const [kind,key] of [['wall','walls'],['room','rooms'],['column','columns'],['zone','zones'],['opening','openings']]){const o=(f[key]??[]).find(o=>o.id===id);if(o)return {kind:kind==='wall'&&o.source==='exterior'?'exterior':kind,id,level:f.level};}
 const support=project().shell.supportLayout.assemblies.find(o=>o.id===id);if(support)return {kind:'support',id,level:builderSupportLevel(project(),support)};
 const p=partObject(id);if(p)return {kind:'part',id,level:p.floorLevel??(p.ownerStoryIndex??p.storyIndex??0)+1};return null;
}
function updateViewLabel(){
 if(!canvas)return;$('viewLabel').textContent=comparison?'Previewing a change':inspection==='house'?(cutaway?'Floor '+cutaway+' cut open':'Whole house'):'Floor '+level+' plan';
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===inspection)));
 renderModeBar();
}
// Floors are always one click away, like levels in a game. In the plan they pick the floor;
// in 3D they cut the house open at that floor, and All shows the whole house.
function renderFloorStack(){
 const el=$('floorStack');if(!session)return;const floors=project().architecture.floors;
 el.hidden=floors.length<2;if(el.hidden){el.innerHTML='';return;}
 const chips=floors.map(f=>'<button type="button" data-level="'+f.level+'" aria-pressed="'+(inspection==='floor'?level===f.level:cutaway===f.level)+'" title="'+(inspection==='floor'?'Plan of floor '+f.level:'Cut the house open at floor '+f.level)+'">'+f.level+'</button>').join('');
 patchHTML(el,'<span class="chips-label">Floor</span>'+(inspection==='house'?'<button type="button" data-level="all" aria-pressed="'+!cutaway+'" title="The whole house">All</button>':'')+chips);
}
function renderLevelTabs(){
 if(!session)return;
 $('lowerContextLabel').hidden=!(inspection==='floor'&&level>1);$('panelsAboveLabel').hidden=inspection!=='floor';
 updateViewLabel();renderFloorStack();
 if(category==='rooms')renderHouse();
}
// Plan always looks straight down at the floor; 3D comes back to where it was.
function showPlan(){chooseLevel(String(cutaway??level));if(canvas.getState().preset!=='top'){canvas.setPreset('top');canvas.fit();}}
// A floor chip: in the plan it picks the floor; in 3D it cuts the house open there (All closes it again).
function floorChip(value){
 if(inspection==='floor'){chooseLevel(value);return;}
 const n=value==='all'?null:Number(value);cutaway=n===cutaway?null:n;if(n)level=n;canvas.setCutaway(cutaway);renderLevelTabs();
}
// The mode bar says what is going on and how to get out of it.
function renderModeBar(){
 const bar=$('modeBar'),drawing=session&&!navTools.includes(tool);
 const names={room:'Drawing a box of walls · drag from corner to corner',wall:'Drawing a wall · drag along the floor',beam:'Drawing a beam · drag across the arrows to hold up the panels above',stair:'Placing a stair · click where it should go',zone:'Keeping an area open · drag across the floor',column:'Placing a column · click inside the house',door:'Adding doors · point at a wall, click to place'+(placed?' · '+placed+' added':''),double_door:'Adding double doors · point at a wall, click to place',garage_door:'Adding a garage door · point at an outside wall'+(placed?' · '+placed+' added':''),window:'Adding windows · point at a wall, click to place'+(placed?' · '+placed+' added':'')};
 document.body.classList.toggle('drawing',Boolean(drawing));
 if(drawing){$('modeText').textContent=names[tool]+' · Esc to stop';$('exactEntry').hidden=!['room','wall','zone','column'].includes(tool);$('modeDone').textContent='Done';bar.hidden=false;bar.dataset.mode='drawing';}
 else if(comparison){$('modeText').textContent='Previewing a change';$('exactEntry').hidden=true;$('modeDone').textContent='Stop preview';bar.hidden=false;bar.dataset.mode='compare';}
 else{bar.hidden=true;bar.dataset.mode='';}
 scheduleViewport();
}
function chooseLevel(value){
 if(comparison)cancelComparison();
 if(value==='house'){if(!navTools.includes(tool))setTool('select');selection=null;canvas.setSelection(null);setInspection('house');}
 else{const next=Number(value);const changed=next!==level;level=next;if(changed||inspection!=='floor'){selection=null;canvas.setFloor(level,{lowerContext:$('lowerContext').checked});canvas.setSelection(null);}concernIds=[];focusedIds=[];if(inspection!=='floor')setInspection('floor');}
 renderLevelTabs();updateViewLabel();renderInspector();refreshSpatial();renderRecommendation();if(comparison)showComparison(comparisonView);
}
// Going to the plan remembers the 3D camera; coming back restores it instead of re-fitting.
function setInspection(next,{fit=true}={}){
 const changed=inspection!==next;if(changed)summaryOpen=false;if(changed&&inspection==='house')homeView=canvas.captureView();
 if(changed&&next==='floor'&&cutaway){cutaway=null;canvas.setCutaway(null);}
 inspection=next;canvas.setInspection(next);
 if(changed){if(next==='house'&&homeView)canvas.restoreView(homeView);else if(fit)canvas.fit();}
 renderLevelTabs();updateViewLabel();if(tool==='select')$('canvasHelp').textContent=toolHelp[next==='house'?'house':'select'];renderInspector();renderSummary();
}
function scheduleViewport(){if(!viewportFrame)viewportFrame=requestAnimationFrame(updateViewport);}
function updateViewport(){
 viewportFrame=0;if(!canvas)return;
 // The house fits between the view bar at the top and the tool dock at the bottom. The summary card
 // takes either a band across the top or a strip down the right, whichever leaves the house more room.
 const c=$('builderCanvas').getBoundingClientRect(),free=freeArea(),card=$('summaryCard').getBoundingClientRect();
 let rect={left:free.left,top:free.top,width:free.right-free.left,height:free.bottom-free.top};
 if(card.width){const below={...rect,top:Math.max(rect.top,card.bottom-c.top+8)};below.height=free.bottom-below.top;const beside={...rect,width:card.left-c.left-12-rect.left};rect=below.width*below.height>=beside.width*beside.height?below:beside;}
 rect={left:rect.left,top:rect.top,width:Math.max(80,rect.width),height:Math.max(80,rect.height)};
 const key=[c.width,c.height,...Object.values(rect)].map(v=>Math.round(v)).join(':');
 if(key!==viewportKey){viewportKey=key;canvas.setUsableViewport(rect,{fit:true});}
}
function saveDraft(){
 try{store.saveDraft(project());$('saveStatus').textContent=storageAvailable?'✓ Saved':'Not saved · download to keep';}
 catch(e){$('saveStatus').textContent='Not saved · export to keep';error(e,'Local saving unavailable');}
}
function cancelComparison(){$('fixEvidence').hidden=true;comparison=null;comparisonView='baseline';canvas.setProject(current().project,current().built);canvas.setComparison(null);canvas.setFindings(displayedFindings(),{affectedIds:liveProposal?.affectedIds??[]});canvas.setTool(tool);$('canvasHelp').textContent=toolHelp[tool==='select'&&inspection==='house'?'house':tool];$('comparisonBadge').hidden=true;renderRecommendation();}
function sync({save=true,analyze=true}={}){
 const s=current();level=Math.min(level,s.project.architecture.floors.length);endPreview();
 canvas.setProject(s.project,s.built);canvas.setFloor(level,{lowerContext:$('lowerContext').checked});
 if(spanTables)canvas.setPanelsAbove($('panelsAbove').checked,{limitIn:longestPublishedSpanIn('floor',loadsFor(s.project),spanTables)});
 if(selection&&!object())selection=null;
 canvas.setSelection(selection);
 renderLevelTabs();
 $('undo').disabled=!s.canUndo;$('redo').disabled=!s.canRedo;
 // Say what Undo and Redo will do, in the words History uses.
 $('undo').title=s.canUndo?'Undo: '+stepName(s.historyDepth)+' · ⌘Z':'Nothing to undo yet';$('redo').title=s.canRedo?'Redo: '+stepName(s.historyDepth+1)+' · ⇧⌘Z':'Nothing to redo';
 $('sizeLabel').textContent=dim(s.project.shell.length)+' × '+dim(s.project.shell.width)+' · '+num(polygonAreaFt2(effectiveEnclosure(s.project.shell)),0)+' ft² footprint';
 updateViewLabel();renderInspector();renderDrawer();renderHouse();renderResults();refreshSpatial();if(save)saveDraft();if(analyze&&builderView)scheduleAnalysis();
 if(!supportsPaused&&!currentSolve()&&pendingSolve?.inputSignature!==builderSignature(s.project))scheduleSolve();
}
// While supports wait in Rooms: what is actually waiting, in a sentence or two (or '').
function supportsWaiting(){
 const p=project(),built=current().built,limit=spanTables?longestPublishedSpanIn('floor',loadsFor(p),spanTables):null,out=[];
 const idle=p.shell.supportLayout.assemblies.filter(a=>!a.id.startsWith('auto-')&&a.kind==='beam_columns'&&a.supportedFloor!=='roof'&&!supportCarries(p,built,{assembly:a}).carries).length;
 const long=Number.isFinite(limit)?(built?.model?.pieces??[]).filter(x=>x.application==='floor'&&Number.isFinite(x.panelClearSpanIn)&&x.panelClearSpanIn>limit+.5).length:0;
 if(idle)out.push(idle===1?'One of your beams isn’t holding anything up yet.':idle+' of your beams aren’t holding anything up yet.');
 if(long)out.push((long===1?'A floor panel overhead (in red) reaches':long+' floor panels overhead (in red) reach')+' further than Sterling panels can.');
 return out.length?' '+out.join(' '):'';
}
function edited(operation,{auto=false,label='',nav=false,roomNotes=false}={}){
 $('fixEvidence').hidden=true;movedKeys=[];
 if(!applyingSolve)supportsPaused=holdingSupports();
 const before=project(),beforeRevision=current().revision,beforeDepth=current().historyDepth;operation();cancelComparison();$('errorBanner').hidden=true;
 const state=current();pendingCorrection=null;activity='';concernIds=[];autoNote=null;
 // A new Undo step gets a label for History; Undo and Redo only move along the list.
 const text=label||editLabel;editLabel='';
 if(!nav&&state.historyDepth===beforeDepth+1&&state.revision!==beforeRevision){historyLabels.length=state.historyDepth;historyLabels[state.historyDepth]=text||'Changed the house';}
 else if(state.historyDepth===beforeDepth&&beforeDepth>=80&&state.revision!==beforeRevision&&text){historyLabels.splice(1,1);historyLabels[state.historyDepth]=text;}
 // Rooms an edit joined or removed are said in the same receipt, never silently.
 if(roomNotes&&!nav&&state.revision!==beforeRevision&&state.historyDepth>beforeDepth){const notes=roomChanges(before,state.project).map(n=>n.text);if(notes.length){pendingNotes.push(...notes);queueMicrotask(flushNotes);}}
 // So are the owner's beams adapting to it: a post added, a beam made deeper (builder-beams.mjs).
 if(!nav&&state.revision!==beforeRevision&&state.beamNotes?.length){pendingNotes.push(...state.beamNotes);queueMicrotask(flushNotes);}
 if(auto&&state.revision!==beforeRevision){
  const changed=[];for(const f of state.project.architecture.floors){const old=before.architecture.floors.find(x=>x.level===f.level);for(const key of ['walls','rooms','columns','zones'])for(const o of f[key])if(JSON.stringify(o)!==JSON.stringify(old?.[key]?.find(x=>x.id===o.id)))changed.push(o.id);}
  recentEdit={ids:changed,level,signature:builderSignature(state.project)};focusedIds=changed;requestedContextKey='';
  if(automaticLayout&&state.autoCorrectionTransaction)pendingCorrection={signature:builderSignature(state.project),revision:state.revision,transaction:state.autoCorrectionTransaction};
 }else{recentEdit=null;focusedIds=[];requestedContextKey='';}
 sync();
}
function flushNotes(){if(!pendingNotes.length)return;const text=pendingNotes.join(' · ');pendingNotes=[];toast(text,{followUp:true});const at=historyLabels.length-1;if(at>0&&!historyLabels[at].includes(text))historyLabels[at]+=' · '+text;}
// The app's own supports give way to design edits; the solver re-adds whatever the new design needs.
const designCommands=new Set(['addRoom','addWall','addZone','moveWall','stretchWall','splitWall','remove','setZone','addStair','setStair','setOpenBoundary']);
function command(c,{release=[]}={}){
 if(!editLabel)editLabel=describeCommand(c);
 const adopted=adoptSupportEdit(c),before=selection;c=adopted.command;
 // The selection follows a beam that becomes the owner's, so its card stays open through the edit.
 if(adopted.newId&&selection?.id===adopted.oldId)selection={...selection,id:adopted.newId};
 try{run(release.length?releaseAndRun(release,c):c);clearHold();if(adopted.newId&&selection?.id===adopted.newId)canvas.setSelection(selection);}
 catch(e){selection=before;editLabel='';if(release.length||!offerRelease(c))throw e;}
}
// History labels, in house words.
function nameOf(level,id){const f=project().architecture.floors.find(x=>x.level===level);const w=f?.walls.find(o=>o.id===id);if(w){const n=w.roomIds.map(r=>f.rooms.find(x=>x.id===r)?.name).filter(Boolean);return w.source==='exterior'?'an outside wall':n.length===2?'the '+n.join('/')+' wall':n[0]?'a '+n[0]+' wall':'a wall';}
 const r=f?.rooms.find(o=>o.id===id);if(r)return r.name;const o=f?.openings?.find(o=>o.id===id);if(o)return 'a '+({door:'door',double_door:'double door',garage_door:'garage door',window:'window'}[o.kind]);if(f?.stairs?.some(o=>o.id===id))return 'the stairs';const z=f?.zones.find(o=>o.id===id);return z?z.name:'it';}
function describeCommand(c){
 if(!c)return '';
 if(c.type==='batch'){const main=c.commands.filter(x=>!/^set(Wall|Room|Column|Zone)$/.test(x.type)||!Object.keys(x.patch??{}).every(k=>k==='locked'));return describeCommand(main.at(-1)??c.commands.at(-1));}
 const n=()=>nameOf(c.level,c.id);
 return ({remove:()=>'Deleted '+n(),addRoom:()=>'Drew '+(c.name??'a room'),addWall:()=>'Drew a wall',addZone:()=>'Kept an area open',moveWall:()=>'Moved '+n(),stretchWall:()=>'Resized '+n(),splitWall:()=>'Split '+n(),setOpenBoundary:()=>c.open?'Opened up '+n():'Put back '+n(),addOpening:()=>'Added a '+({door:'door',double_door:'double door',window:'window'}[c.kind]??'door'),moveOpening:()=>'Moved '+n(),setOpening:()=>'Changed '+n(),addStair:()=>'Added stairs',setStair:()=>'Changed the stairs',setRoom:()=>'Changed '+n(),setZone:()=>'Changed '+n(),moveExterior:()=>'Moved an outside wall',setShell:()=>'Changed the house outline',setSupportPosts:()=>'Beam on '+(c.columns.length?c.columns.length+' post'+(c.columns.length===1?'':'s'):'no posts'),setSupport:()=>c.patch?.connector?'Beam connectors → '+(c.patch.connector==='hanger'?'exposed hangers':'hidden'):c.patch?.fit?'Beam '+(c.patch.fit==='flush'?'flush with the wall':'wider than the wall'):'Changed a beam',moveSupport:()=>'Moved a beam',setWall:()=>c.patch?.finish?'Made '+n()+' '+(c.patch.finish==='wood'?'wood':'painted'):'Changed how '+n()+' is built',setConstructionLocks:()=>'Changed construction settings'}[c.type]??(()=>'Changed the house'))();
}
function run(c){
 if(holdingSupports()&&c.type!=='moveExterior'){
  // The app's supports stay put; only one that would make the edit impossible gives way.
  try{edited(()=>session.command(c),{auto:true,roomNotes:true});return;}
  catch(e){if(!designCommands.has(c.type)||!project().shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-')))throw e;}
  edited(()=>session.command({type:'batch',commands:[{type:'setShell',shell:withoutAutoSupports(project().shell)},c]}),{auto:true,roomNotes:true});return;
 }
 const auto=project().shell.supportLayout.assemblies.some(a=>a.id.startsWith('auto-'));
 // A plain rectangle resizes as a whole house so rooms follow the moved wall.
 // On an upper floor an outside wall shapes that floor alone; it may step back from or reach past the floor below.
 if(c.type==='moveExterior'&&c.level>1){floorOutlineDrag(c);return;}
 if(c.type==='moveExterior'){const resized=resizeFromWallPush(project(),c);if(resized){changedKeys=['length','width'];edited(()=>session.replace(resized,{allowAutomatic:true}),{auto:true});return;}}
 if(auto&&c.type==='moveExterior')c={type:'setShell',shell:footprintAPI.pushEnclosureWall(withoutAutoSupports(project().shell),c.id,c.offsetIn)};
 else if(auto&&designCommands.has(c.type))c={type:'batch',commands:[{type:'setShell',shell:withoutAutoSupports(project().shell)},c]};
 edited(()=>session.command(c),{auto:true,roomNotes:true});
}
const holdTarget=c=>c.id?c:c.commands?.find(x=>x.id&&x.level);
// When only pins stand in the way, say which ones next to the object and offer to release them and finish the edit as one Undo step.
function offerRelease(c){
 const holds=holdsFor(project(),c),t=holdTarget(c);if(!holds||!t)return false;
 const f=getFloor(project(),t.level),wall=f.walls.find(w=>w.id===t.id),kind=wall?(wall.source==='exterior'?'exterior':'wall'):f.rooms.some(r=>r.id===t.id)?'room':f.columns.some(o=>o.id===t.id)?'column':f.zones.some(z=>z.id===t.id)?'zone':null;
 if(!kind)return false;
 if(selection?.id!==t.id)selectObject({kind,level:t.level,id:t.id});
 hold={command:c,holds,id:t.id};menuOpen=true;detailsOpen=false;$('errorBanner').hidden=true;
 // What holds the edit back pulses on the plan, so the blocker is visible, not just named.
 canvas.setEmphasis(holds.filter(h=>h.id!==t.id).map(h=>h.id));renderInspector();
 announce(holds.map(h=>describeHold(h,project()).what).join('. ')+'.');
 return true;
}
function clearHold(){if(hold){hold=null;canvas?.setEmphasis([]);}}
// What already pins the selected object, found by asking whether it could be deleted. Cached per edit.
function pinsOn(kind,lvl,id){
 if(!['wall','room','column','zone'].includes(kind))return [];
 const key=current().revision+':'+lvl+':'+id;if(pinCache?.key===key)return pinCache.holds;
 let holds=[];try{holds=holdsFor(project(),{type:'remove',level:lvl,id})??[];}catch{}
 // A room's own pin already has its checkbox in the menu.
 if(kind==='room')holds=holds.filter(h=>h.id!==id);
 pinCache={key,holds};return holds;
}
const lockIcon='<svg class="lock-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7h8v6H4zM5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
// Delete says in advance when it will ask: "Delete…" with a padlock.
const deleteButton=kind=>{const held=selection&&pinsOn(kind,selection.level??level,selection.id).length;return '<button class="danger" data-action="delete"'+(held?' title="Something holds this; you’ll be asked first"':'')+'>'+(held?lockIcon+'Delete…':'Delete')+'</button>';};
function pinsHTML(kind){
 const lvl=selection.level??level,p=project();
 const show=h=>h.id!==selection.id?'<button class="text-button" data-pulse="'+esc(h.id)+'" data-level="'+h.level+'">Show</button>':'';
 if(hold?.id===selection.id){
  const verb=holdVerb(hold.command),one=hold.holds.length===1,d=hold.holds.map(h=>describeHold(h,p));
  const go=one?d[0].release+' and '+verb:'Release '+(hold.holds.length===2?'both':'all')+' and '+verb;
  return '<div class="hold-card" role="alert"><strong>'+lockIcon+'Can’t '+esc(verb)+' this yet</strong><ul>'+hold.holds.map((h,i)=>'<li><span>'+esc(d[i].what)+'</span>'+show(h)+'</li>').join('')+'</ul><div class="hold-actions"><button class="primary" data-action="hold-run">'+esc(go)+'</button><button data-action="hold-cancel">Keep it</button></div></div>';
 }
 const pins=pinsOn(kind,lvl,selection.id);if(!pins.length)return '';
 return '<div class="pins">'+pins.map((h,i)=>{const x=describeHold(h,p);return '<div class="pin-row">'+lockIcon+'<span>'+esc(x.what)+'</span>'+show(h)+'<button data-release-pin="'+i+'">'+esc(x.release)+'</button></div>';}).join('')+'</div>';
}
// Drawing ends like most design tools: back to Select with the new object selected, ready to name or adjust.
const addedKinds={addStair:['stair','stairs'],addRoom:['room','rooms'],addZone:['zone','zones'],addWall:['wall','walls'],addColumn:['column','columns'],addOpening:['opening','openings']};
function addAndSelect(c){
 // A drawn beam is sized here (posts only where its ends rest on nothing), then selected so its card can fine-tune it.
 if(c.type==='addSupport'){const x=c.assembly,al=x.axis==='length'?0:1,pt=u=>{const q=[0,0];q[al]=u;q[1-al]=x.position;return q;};
  const r=sizedDrawnBeam(project(),c.level,pt(x.start),pt(x.end));if(r.reason&&!r.command){error(new Error(r.reason));return false;}
  editLabel='Drew a beam';command(r.command);setTool('select');selectObject({kind:'support',id:r.id,level:c.level});
  // The receipt says what the beam does now and, while supports wait in Rooms, offers the step that finishes the job.
  const waiting=supportsPaused,words=drawnBeamWords(project(),r.drawn,{waiting}),stair=r.replaced.some(id=>id.startsWith('auto-stair-'));
  const text='Added a beam'+(r.drawn.wallStop?' that meets your wall on its line':r.drawn.reached?' across the floor':'')+(r.posts?' on '+r.posts+' post'+(r.posts===1?'':'s'):'')+'; it '+words.text+'.'+(r.ok?'':' '+r.reason)+
   (r.replaced.length?' It takes the place of the app’s '+(stair?'stair beam':'beam')+' there'+(waiting?'; Plan supports fills in around it.':'.'):'');
  toast(text,{action:waiting&&(r.replaced.length||words.turns)?{name:'plan-supports',label:'Plan supports'}:null});return;}
 const kind=addedKinds[c.type];if(!kind){command(c);return;}
 const ids=()=>(getFloor(project(),c.level)?.[kind[1]]??[]).map(o=>o.id),before=new Set(ids());
 command(c);const id=ids().find(id=>!before.has(id));
 // Doors and windows stay picked until Esc, so a row of windows is one click each.
 if(id&&kind[0]==='opening'&&['door','double_door','garage_door','window'].includes(tool)){placed++;renderModeBar();announce('Added a '+c.kind.replace('_',' ')+'. Click another wall, or press Esc.');return;}
 if(id){setTool('select');selectObject({kind:kind[0],id,level:c.level});announce('Added '+({opening:c.kind?.replace('_',' ')}[kind[0]]??kind[0])+'.');}
}
function updateObject(type,patch){
 const o=object(),changed=Object.fromEntries(Object.entries(patch).filter(([k,v])=>JSON.stringify(o[k])!==JSON.stringify(v))),commands=[];
 const ownerLevel=selection?.level??level;
 if(o.locked&&changed.locked===false){commands.push({type,level:ownerLevel,id:o.id,patch:{locked:false}});delete changed.locked;}
 if(Object.keys(changed).length)commands.push({type,level:ownerLevel,id:o.id,patch:changed});
 if(commands.length)command({type:'batch',commands});
}
function setTool(next){
 if(!navTools.includes(next)){selection=null;concernIds=[];focusedIds=[];recentEdit=null;canvas.setSelection(null);$('fixEvidence').hidden=true;refreshSpatial();renderRecommendation();}
 if(next!==tool){exactOpen=false;placed=0;}
 // Any tool works from any step; drawing happens on the plan.
 if(!navTools.includes(next)&&inspection==='house')setInspection('floor');
 // Shapes are drawn on the floor plane; a plan view makes corners land where the pointer is.
 if(!navTools.includes(next)&&canvas.getState().preset!=='top')canvas.setPreset('top');
 tool=next;canvas.setTool(next);document.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===next)));
 $('canvasHelp').textContent=toolHelp[next==='select'&&inspection==='house'?'house':next]??'';
 renderModeBar();renderInspector();if(category==='rooms')renderHouse();
}
function drawForm(){
 const name={room:'Box',wall:'Wall',column:'Column',zone:'Keep-open area',door:'Door',double_door:'Double door',garage_door:'Garage door',window:'Window'}[tool];
 if(!name)return '';
 if(['door','double_door','garage_door','window'].includes(tool))return '<section class="inspector-section"><p class="tool-intro">'+esc(toolIntro[tool])+'</p></section>';
 return '<section class="inspector-section"><p class="tool-intro">'+esc(toolIntro[tool])+'</p><details><summary>Type exact coordinates instead</summary><form data-form="draw"><div class="field-grid">'+field('ax','Start X',24)+field('ay','Start Y',24)+(tool==='column'?'':field('bx','End X',120)+field('by','End Y',tool==='wall'?24:120))+'</div>'+(['room','zone'].includes(tool)?input('name','Name',name):'')+unitHelp()+submit('Add '+name.toLowerCase())+'</form></details></section>';
}
const supportName=o=>o.kind==='bearing_wall'?'Retained CLT bearing wall':'Retained beam + posts';
const supportMaterials={glulam:'Conceptual glulam',generic_timber:'Generic timber assumption'};
const layups={TL300S:'3-ply · 4.125 in',TL500S:'5-ply · 6.875 in',TL700S:'7-ply · 9.625 in'};
// A beam's card: pick how many posts hold it up (each tile shows the beam it needs), flush or wider on the wall below,
// and how its ends and posts connect. Moving or changing a beam the app placed makes it yours; one click hands it back.
const endWords={outside:'an outside wall',clt:'a CLT wall',framed:'a stud wall (a post is built into it)',wall_end:'the end of the wall that carries on along its line'};
// The design package's line for a compound roof's framing: hips, valleys and ridges, or a cross-gable's valleys only.
function compoundFramingCheck(h){
 const list=[h.hipCount&&h.hipCount+' hip beam'+(h.hipCount===1?'':'s'),h.valleyCount&&h.valleyCount+' valley beam'+(h.valleyCount===1?'':'s'),h.ridgeCount&&h.ridgeCount+' ridge beam'+(h.ridgeCount===1?'':'s'),(h.postCount||h.wings.length)&&h.postCount+' post'+(h.postCount===1?'':'s')].filter(Boolean).join(', ');
 const rests=(h.wallRests??[]).length?' '+h.wallRests.length+' point'+(h.wallRests.length===1?'':'s')+' where roof lines meet rest'+(h.wallRests.length===1?'s':'')+' on a room wall you chose instead of a post.':'';
 if(!h.wings.length)return 'Valley framing: '+list+' run under the valleys where the wings’ roofs meet, from the outside walls up to the ridge beams. The valley sections'+(h.postCount?' and posts':'')+' are placeholders: their sizes and the connections at the ridge beams and the walls need design.'+rests+(h.needsDesign.length?' '+h.needsDesign.join(' '):'');
 return 'Hip roof framing: '+list+' follow the roof’s hips, valleys and ridges over the wings. The hip and valley sections and the posts where roof lines meet are placeholders: their sizes, the connections where they meet and at the walls, the outward push at the corners and what carries the posts need design.'+rests+(h.needsDesign.length?' '+h.needsDesign.join(' '):'');
}
// A post where roof lines meet (builder-roof-posts-ui.mjs): a wall takes over, it goes back, or it moves along the ridge.
function roofPostChoice(spec,postId=null){
 const [what,id]=String(spec).split(':'),o=postId||id?null:object(),r=roofPostCommand(project(),catalog,postId??id??o?.pieceId??o?.id,what);if(!r)return;
 editLabel=r.label;command(r.command);if(r.select)selectObject(r.select);
}
function beamCardHTML(o,close){
 const p=project(),auto=o.id.startsWith('auto-'),opts=beamOptions(p,o.id,loadsFor(p));
 const name=o.id.startsWith('auto-ridge-')?'Ridge beam':o.id.startsWith('auto-stair-')?'Stair opening beam':o.id.startsWith('auto-porch-')?'Porch beam':'Beam';
 const holds=o.supportedFloor==='roof'?(o.id.startsWith('auto-porch-')?'the porch roof':'the roof'):'the floor above';
 let h='<header><strong>'+name+'</strong><small>'+dim(o.beam.width)+' × '+dim(o.beam.depth)+'</small>'+close+'</header>';
 // Whether panels overhead actually rest on it comes first, with the one step that makes it carry.
 const c=o.supportedFloor==='roof'?{carries:true}:supportCarries(p,current().built,{assembly:o});
 h+='<p class="menu-note">'+(c.carries?'Holds up '+holds+'. ':'')+(auto?'Placed by the app; drag it on the plan or pick posts below to make it yours.':'Set by you; the app plans the rest around it.')+'</p>';
 let releaseShown=false;
 if(!c.carries){
  // Along the panels it carries once they turn, but only if it reaches across; a stairwell on its line stops that.
  const lv=selection?.level??level,reach=c.reach??supportReach(p,lv,o.axis,o.position),full=reach&&o.start<=reach[0]+12&&o.end>=reach[1]-12;
  const blocked=reach&&!full&&stairwellOnLine(p,lv,o.axis,o.position,reach[0],reach[1]),turns=!auto&&o.axis===p.shell.floorAxis&&full;
  const waiting=supportsPaused&&!currentSolve(),planning=solveBusy&&!supportsPaused;
  const why=blocked?'It stops at the stairwell, so it doesn’t reach across the floor and the panels above can’t rest on it.':c.why;
  const next=turns?(waiting?' Plan supports turns the floor panels to rest on it.':planning?' The app is turning the floor panels to rest on it…':' The floor panels can’t turn to rest on it here.'):blocked?' Move it clear of the stair, or let the app place it.':'';
  h+='<div class="stair-fix" role="status"><p class="menu-note"><strong>Not holding anything up yet.</strong> '+esc(why+next)+'</p><div class="button-row">'+
   (turns&&waiting?'<button class="primary" data-action="plan-supports">Plan supports</button>':'')+
   (c.reach&&!blocked?'<button'+(turns&&waiting?'':' class="primary"')+' data-action="beam-reach">Reach across the floor ('+dim(c.reach[1]-c.reach[0])+')</button>':'')+
   (!auto&&(blocked||!turns||!waiting)?'<button data-action="release-support">Let the app place it</button>':'')+'</div></div>';
  releaseShown=!auto&&(blocked||!turns||!waiting);
 }
 // A beam over a stair (one moved there before, or a stair moved under it) says so in place, with its one-click fixes.
 const stairCheck=beamStairCheck(p,o);
 if(stairCheck)h+='<div class="stair-fix" role="alert" data-beam-stair="'+stairCheck.kind+'"><p class="menu-note"><strong>'+(stairCheck.kind==='stairwell'?'Crosses the stairwell.':'In the stair’s headroom.')+'</strong> '+esc(stairCheck.message.replace(/^This beam would /,'It would '))+'</p><div class="button-row">'+stairCheck.fixes.map((f,i)=>'<button'+(i?'':' class="primary"')+' data-action="beam-stair-fix:'+i+'">'+esc(f.label)+'</button>').join('')+'</div></div>';
 // A beam or a wall can hold up the same line: one click puts a wall under it, and Open on that wall brings a beam back.
 const asWall=beamWallPlan(p,o.id);
 h+='<p class="mini-label">Held up by</p><div class="segmented card-switch" role="group" aria-label="Held up by"><button aria-pressed="true">Beam</button><button data-action="beam-to-wall" aria-pressed="false"'+(asWall.reason?' disabled title="'+esc(asWall.reason)+'"':'')+'>Wall</button></div>'+
  (asWall.reason?'<p class="menu-note">'+esc(asWall.reason)+'</p>':asWall.acrossStair?'<p class="menu-note">Where it crosses the stair it stays a beam, so the stair keeps its headroom.</p>':'');
 if(!opts)return h;
 const ends=[opts.ends.start,opts.ends.end].map(e=>e?endWords[e]:'a post');
 h+='<p class="card-sub">Ends rest on '+(ends[0]===ends[1]?ends[0]+' at both ends':ends[0]+' and '+ends[1])+'.</p>';
 for(const t of opts.options)if(t.ok&&!stairCheck&&beamStairConflict(p,{...o,beam:{...o.beam,...t.beam}})){t.ok=false;t.reason='A beam this deep would hang into the stair’s headroom.';}
 h+='<p class="mini-label">Posts</p><div class="tiles beam-posts">'+opts.options.map(t=>'<button type="button" data-beam-posts="'+t.posts+'" aria-pressed="'+(o.columns.length===t.posts)+'"'+(t.ok?'':' aria-disabled="true" title="'+esc(t.reason)+'"')+'><strong>'+(t.posts?t.posts+' post'+(t.posts===1?'':'s'):'No posts')+'</strong><small>'+(t.ok?dim(t.beam.depth)+' deep':'too deep')+'</small></button>').join('')+'</div>';
 if(opts.canFlush)h+='<p class="mini-label">On the wall below</p><div class="segmented card-switch" role="group" aria-label="Fit on the wall"><button data-beam-fit="flush" aria-pressed="'+(opts.fit==='flush')+'" title="No wider than the '+dim(opts.wallThicknessIn)+' wall it sits on">Flush with the wall</button><button data-beam-fit="proud" aria-pressed="'+(opts.fit!=='flush')+'">Wider than the wall</button></div>';
 h+='<p class="mini-label">Ends and posts connect with</p><div class="segmented card-switch" role="group" aria-label="Connection"><button data-beam-connector="hidden" aria-pressed="'+(opts.connector==='hidden')+'">Hidden connectors</button><button data-beam-connector="hanger" aria-pressed="'+(opts.connector==='hanger')+'">Exposed hangers</button></div><p class="menu-note">Sterling’s common connectors (Design Manual p. 23). The exact part and its capacity come from the engineer.</p>';
 if(o.columns.length&&!auto)h+='<p class="mini-label">Slide the posts</p>'+o.columns.map((c,i)=>'<input type="range" data-post-slide="'+i+'" min="'+Math.ceil(o.start)+'" max="'+Math.floor(o.end)+'" step="1" value="'+c.at+'" aria-label="Post '+(i+1)+' along the beam">').join('');
 if(!auto&&!releaseShown)h+='<div class="menu-actions"><button type="button" class="text-button" data-action="release-support">Let the app place it</button></div>';
 return h;
}
// Edits to a support the app placed make it the owner's first, in the same Undo step, and the selection follows it.
function adoptSupportEdit(c){
 const SUPPORT_EDITS=['moveSupport','setSupport','setSupportPosts'],targets=c.type==='batch'?c.commands:[c];
 const autoId=targets.find(x=>SUPPORT_EDITS.includes(x.type)&&x.id?.startsWith('auto-'))?.id;if(!autoId)return {command:c,newId:null};
 const newId=freshSupportId(project()),level=targets.find(x=>x.id===autoId).level,rewrite=x=>x.id===autoId?{...x,id:newId}:x;
 return {command:{type:'batch',commands:[{type:'keepSupport',level,id:autoId,newId},...targets.map(rewrite)]},newId,oldId:autoId};
}
function supportHTML(o){
 let html='<section class="inspector-section"><h3>'+supportName(o)+'</h3><p class="field-help">Supports '+(o.supportedFloor==='roof'?'the roof':'Floor '+o.supportedFloor)+' from occupied Floor '+builderSupportLevel(project(),o)+'. </p><form data-form="support"><div class="field-stack">'+select('axis','Assembly direction',{length:'Along X (building length)',width:'Along Y (building width)'},o.axis)+field('position','Line position along '+(o.axis==='length'?'Y':'X'),o.position)+field('start','Start along '+(o.axis==='length'?'X':'Y'),o.start)+field('end','End along '+(o.axis==='length'?'X':'Y'),o.end)+'</div>';
 if(o.kind==='bearing_wall')html+='<div class="field-stack">'+select('layup','CLT wall layup',layups,o.layup)+'</div>';
 else{
  html+='<h3 class="section-label">Beam section</h3><div class="field-stack">'+select('beamMaterial','Material assumption',supportMaterials,o.beam.material)+'</div><div class="field-grid">'+input('beamWidth','Beam width (in)',o.beam.width)+input('beamDepth','Beam depth (in)',o.beam.depth)+'</div>';
  html+=o.columns.map((p,i)=>'<fieldset class="support-post"><legend>Post '+(i+1)+'</legend><details><summary>Member identity</summary><span class="object-id">'+esc(p.id)+'</span></details><div class="field-stack">'+field('postAt'+i,'Position along '+(o.axis==='length'?'X':'Y'),p.at)+select('postMaterial'+i,'Material assumption',supportMaterials,p.material)+'</div><div class="field-grid">'+input('postWidth'+i,'Post width (in)',p.width)+input('postDepth'+i,'Post depth (in)',p.depth)+'</div></fieldset>').join('');
 }
 return html+unitHelp()+submit('Apply exact support dimensions')+'</form><form data-form="moveSupport"><h3>Move the whole assembly</h3><div class="field-grid">'+field('dx','Move X',0)+field('dy','Move Y',0)+'</div>'+submit('Move support')+'</form><details><summary>Section assumptions</summary><p class="metrics-note">Manual beam/post sections are assumptions. Bearing, capacity, connections, loads and foundations require design. Grades, hardware and prices are unknown.</p></details></section>';
}
function provenanceHTML(records){return [...new Map((records??[]).map(r=>[JSON.stringify(r),r])).values()].map(r=>'<p class="provenance">'+esc(plain(r.source_id??r.kind??'Source'))+(r.pdf_page?' · PDF page '+esc(r.pdf_page):'')+(r.locator?' · '+esc(r.locator):r.description?' · '+esc(plain(r.description)):'')+'</p>').join('');}
function physicalHTML(o){
 const details=canvas.getSelectionDetails(selection)??{},piece=details.piece??current().built.model.pieces.find(p=>p.id===o.id),part=details.part??current().built.solids.parts.find(p=>p.id===o.id||p.pieceId===o.id),seams=details.seams??[],connections=details.connections??[],rule=joints.records.find(r=>r.id===project().shell.joint),stock=piece?current().built.model.stocks.find(s=>s.id===piece.stockId):null,record=piece?catalog.find(p=>p.id===piece.sku)??catalog.find(p=>p.layup===piece.layup):null;
 const fact=(label,value)=>'<dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd>',safeDim=v=>Number.isFinite(v)?dim(v):'Unknown';
 let html='<section class="inspector-section" data-part-details><dl class="piece-facts">';
 if(piece){html+=fact('Cut from',stock?piece.sku+' · '+dim(stock.width)+' × '+dim(stock.length)+' (stock '+stock.id+')':'No Sterling panel is big enough')+fact('Cut size',safeDim(piece.cutWidth)+' × '+safeDim(piece.cutLength))+fact('Thickness',layups[piece.layup]??safeDim(piece.thickness))+fact('Covers',num(piece.area/144)+' ft²');if(Number.isFinite(piece.panelClearSpanIn))html+=fact('Clear span',dim(piece.panelClearSpanIn));html+=fact('Strong direction',plain(piece.strongAxis??'See panel geometry'));}
 if(part)html+=fact('Volume',Number.isFinite(part.volumeIn3)?num(part.volumeIn3/1728,2)+' ft³':'Unknown');
 if(details.seam)html+=fact('Joins panels',(details.seam.participantIds??[details.seam.pieceA,details.seam.pieceB]).filter(Boolean).join(', '));
 html+='</dl>';
 if(o.application==='guard')html+='<p class="field-help">Marks the open balcony edge. Guard height, material and attachment are not designed here.</p>';
 if(piece?.application==='balcony')html+='<p class="field-help">Exposed balcony panels need weather protection, drainage, guards and supports designed separately.</p>';
 html+='<details><summary>Edges, joints & sources</summary><p class="field-help">'+esc(rule?.label??'Panel edge joint')+' · '+esc(rule?.machining??'Connection geometry unresolved.')+'</p>';
 if(piece)html+='<p class="field-help">'+((piece.operations??[]).length?(piece.operations??[]).map(op=>esc(op.kind==='half_lap'?'Half-depth lap':'Edge recess')+' · '+safeDim(op.end-op.start)+' wide').join('<br>'):'No machined edge cuts on this panel.')+'</p>';
 html+='<p class="field-help">'+seams.length+' panel seams · '+connections.length+' connections touch this piece. Contact geometry is not a strength check.</p>';
 if(seams.length)html+='<div class="object-list">'+seams.map(s=>'<button data-locate="'+esc(s.id)+'">Seam '+esc(s.id)+'</button>').join('')+'</div>';
 if(connections.length)html+=connections.map(c=>'<p class="field-help">'+esc(plain(c.interpretation??c.message??c.description??'Interface '+c.id+' requires connection design.'))+'</p>').join('');
 html+=provenanceHTML([...(record?.provenance??[]),...(rule?.provenance??[])])+'</details></section>';
 return html;
}
// Replace a panel's markup without losing the user's place: focus, scroll and open sections survive.
function patchHTML(el,html){
 if(el.__html===html)return;
 const active=document.activeElement,inside=el.contains(active),scroller=el.closest('.panel-scroll')??el,scroll=scroller.scrollTop;
 const key=inside?(active.name?'[name="'+CSS.escape(active.name)+'"]'+(active.type==='radio'?':checked':''):active.dataset?.shape?'[data-shape="'+active.dataset.shape+'"]':active.dataset?.construction?'[data-construction="'+active.dataset.construction+'"]':null):null;
 const open=new Set([...el.querySelectorAll('details[open]>summary')].map(s=>s.textContent));
 el.innerHTML=html;el.__html=html;
 for(const s of el.querySelectorAll('details>summary'))if(open.has(s.textContent))s.parentElement.open=true;
 scroller.scrollTop=scroll;if(key)el.querySelector(key)?.focus({preventScroll:true});
}
// ---- Edit menu next to the click (game-style); "More…" opens the full editor in the side panel. ----
const wallWhat=(o,kind)=>{const stories=project().architecture.floors.length,carries=(selection?.level??level)<stories?'the floor above':'the roof';return kind==='exterior'?'CLT outside wall':o.bearing==='candidate'?({clt:'Load-bearing CLT wall',framed:'Load-bearing stud wall'}[o.construction])+' · carries '+carries:'Stud wall · doesn’t carry the structure';};
const wallLength=w=>Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]);
const garageWallFor=room=>floor().walls.filter(w=>w.source==='exterior'&&!w.open&&w.roomIds?.includes(room.id)&&wallLength(w)>=110).sort((a,b)=>wallLength(b)-wallLength(a))[0]??null;
const openingWallOf=o=>{const f=getFloor(project(),selection?.level??level);return f.walls.find(w=>(Math.abs(w.a[1]-w.b[1])<1e-6?'x':'y')===o.axis&&Math.abs(w.a[o.axis==='x'?1:0]-o.center[o.axis==='x'?1:0])<1e-3&&o.center[o.axis==='x'?0:1]>=Math.min(w.a[o.axis==='x'?0:1],w.b[o.axis==='x'?0:1])-1e-3&&o.center[o.axis==='x'?0:1]<=Math.max(w.a[o.axis==='x'?0:1],w.b[o.axis==='x'?0:1])+1e-3);};
// Turn and reverse keep the stair centred where it is; width grows from the centre line.
// The stair as the owner asked for it, before it is slid to the nearest spot where it fits.
function stairChange(st,lvl,key,value){
 const shell=project().shell;
 if(key==='width')return {...st,width:value};
 if(key==='flip')return reversedStair(shell,lvl,st);
 if(key==='turn')return turnedStair(shell,lvl,st);
 if(key==='landing')return reshapedStair(shell,lvl,st,{landingAt:value});
 // A new shape starts with its landing in the middle again.
 const next=reshapedStair(shell,lvl,{...st,landingAt:undefined},{shape:value});delete next.landingAt;return next;
}
const stairShapeNames={straight:'Straight',landing:'Landing',left:'Turn left',right:'Turn right'};
function stairShapeWords(g){return g.shape==='straight'?'straight':g.shape==='landing'?'landing at step '+g.landingAt:'turns '+g.shape+' at step '+g.landingAt;}
const roomUseNames={living:'Living',kitchen:'Kitchen',dining:'Dining',bedroom:'Bedroom',bath:'Bathroom',office:'Office',garage:'Garage',closet:'Closet',laundry:'Laundry',other:'Other'};
function stairsHTML(){
 const p=project(),n=p.shell.storyHeights.length;if(n<2)return '';
 let h='<h3>Stairs</h3>';
 for(let lvl=1;lvl<n;lvl++){
  const st=getFloor(p,lvl).stairs?.[0];
  if(!st){h+='<div class="stair-row"><span>Floor '+lvl+' to '+(lvl+1)+'</span><button data-add-stair="'+lvl+'">Add a stair</button></div>';continue;}
  const g=stairGeometry(p.shell,lvl,st);
  h+='<div class="stair-row"><span>Floor '+lvl+' to '+(lvl+1)+'<small>'+g.risers+' steps · '+stairShapeWords(g)+'</small></span><button data-show-stair="'+lvl+':'+st.id+'">Show</button></div>';
 }
 return h;
}
// One selection card per object: what it is and its state, its controls, its verbs, and exact
// numbers that expand in place. Builder-only detail (supports, panels) opens beside it on request.
function objectMenuHTML(){
 const o=object(),kind=selection.kind,close='<button class="icon-button" data-action="close-menu" aria-label="Close" title="Close · Esc">×</button>',details=builderView?'<button data-action="more-details" title="Construction detail">Details…</button>':'';
 const exact=(body,summary='Exact size & position')=>'<details class="card-exact"><summary>'+summary+'</summary>'+body+'</details>';
 const issue=noticesFor(selection.id).map(n=>'<div class="card-issue">'+issueIcon+'<span>'+esc(n.title)+'</span>'+(n.fix?'<button data-notice-fix="'+esc(n.id)+'">'+esc(n.fix.label)+'</button>':'')+'</div>').join('');
 if(kind==='wall'||kind==='exterior'){
  const len=Math.hypot(o.b[0]-o.a[0],o.b[1]-o.a[1]),names=o.roomIds?.map(id=>floor().rooms.find(r=>r.id===id)?.name).filter(Boolean)??[];
  // Builders see what the app made this wall and can lock it; homeowners only shape the plan.
  let builder='';
  if(builderView&&kind!=='exterior'&&!o.open){
   // A beam is never a wall construction: a wall becomes a beam through its look ("Open, beam above") and the beam's own card.
   const chips=[['auto','Auto'],['framed','Stud'],['clt','CLT']].map(([v,t])=>v==='auto'?'<button data-action="release-wall" aria-pressed="'+!o.locked+'" title="Let the app choose">Auto</button>':'<button data-construction="'+v+'" aria-pressed="'+(o.locked?o.construction===v:false)+'">'+t+'</button>').join('');
   builder='<div class="builder-line"><strong>'+esc(wallWhat(o,kind))+'</strong><span>'+(o.locked?'🔒 set by hand':'Auto')+'</span></div><div class="chips" role="group" aria-label="Build it as">'+chips+'</div>';
  }else if(builderView&&kind==='exterior')builder='<div class="builder-line"><strong>CLT outside wall</strong><span>Auto</span></div>';
  const title=kind==='exterior'?'Outside wall':names.length>1?names.join(' / '):names[0]?names[0]+' wall':'Wall';
  // How the wall looks is the owner's choice: painted drywall, exposed wood, or open (two rooms, no wall between them,
  // as in an open-plan kitchen). The app builds whatever the look needs; an outside wall chooses its inside face.
  const look=o.open?'open':wallFinish(o),lookButton=(v,t)=>'<button data-wall-look="'+v+'" aria-pressed="'+(look===v)+'">'+t+'</button>',beamAbove=o.open&&kind!=='exterior'?beamAlongEdge(project(),selection?.level??level,o):null;
  const openChips=kind==='exterior'?'<p class="mini-label">Inside face</p><div class="segmented card-switch" role="group" aria-label="Inside face">'+lookButton('wood','Wood')+lookButton('painted','Painted')+'</div>':'<div class="segmented card-switch three" role="group" aria-label="How the wall looks">'+lookButton('painted','Painted')+lookButton('wood','Wood')+lookButton('open',o.bearing==='candidate'||beamAbove?'Open, beam above':'Open, no wall')+'</div>'+(beamAbove?'<p class="menu-note">A beam above takes the wall’s place. <button data-select="'+esc(beamAbove.id)+'">Show the beam</button></p>':'');
  // Whether this wall holds up the floor above: the app decides, or the owner says it always does. Either way the card
  // says plainly whether panels overhead actually rest on it.
  let carry='';
  if(kind!=='exterior'&&!o.open){const lv=selection?.level??level,top=lv>=project().architecture.floors.length,c=supportCarries(project(),current().built,{wall:o,level:lv});
   carry='<p class="mini-label">Holds up '+(top?'the roof':'the floor above')+'</p><div class="segmented card-switch" role="group" aria-label="Holds up the floor above"><button data-wall-support="auto" aria-pressed="'+!o.support+'">If needed</button><button data-wall-support="on" aria-pressed="'+Boolean(o.support)+'">Always</button></div>'+
    (c.carries?'<p class="menu-note">Panels overhead rest on this wall. Open it and a beam takes over.</p>':o.support||o.bearing==='candidate'?'<p class="menu-note">'+esc(c.why)+(o.support?' Plan supports will make it carry them'+(c.why?.includes('same way')?' by turning the panels if it can':'')+'.':'')+'</p>':'');}
  const note=o.open==='auto'?'<p class="menu-note">An open edge the app added so each room has a simple outline. Draw walls to divide this space your way.</p>':'';
  const joins=kind!=='exterior'&&names.length===2&&!o.open?'<p class="menu-note">Deleting it joins '+esc(names[0])+' and '+esc(names[1])+' into one room.</p>':'';
  let body='<p class="field-help">From '+dim(o.a[0])+', '+dim(o.a[1])+' to '+dim(o.b[0])+', '+dim(o.b[1])+'</p>';
  if(kind==='exterior'){
   // An upper floor with its own outline has its own outside walls (floor outlines, porch-outlines.mjs).
   const here=shellAtLevel(project().shell,floor().level),edge=enclosureEdges(here).find(e=>e.id===o.exteriorId)??{id:o.exteriorId,length:len,start:o.a,end:o.b};
   body+='<form data-form="exterior"><div class="field-grid">'+field('offset','Push in (+) or out (−)',0)+(floor().level===1?field('length','Full wall length',edge.length):'')+'</div>'+submit(floor().level===1?'Move / resize wall':'Move wall')+'</form>';
   if(footprintAPI.footprintEdges(here).some(raw=>raw.id===edge.id&&JSON.stringify(raw.start)===JSON.stringify(edge.start)&&JSON.stringify(raw.end)===JSON.stringify(edge.end)))body+='<details><summary>Add a step in this wall</summary><form data-form="step"><div class="field-grid">'+field('start','Step starts at',edge.length*.25)+field('length','Step length',edge.length*.5)+field('depth','Step depth (inward)',24)+'</div>'+submit('Add step')+'</form></details>';
  }else if(!o.open){
   body+='<form data-form="moveWall"><div class="field-grid">'+field('dx','Move X by',0)+field('dy','Move Y by',0)+'</div>'+submit('Move wall')+'</form><form data-form="stretch"><div class="field-grid">'+select('end','End',{a:'Start',b:'End'},'b')+field('position','Move that end to '+(o.a[1]===o.b[1]?'X':'Y'),o.a[1]===o.b[1]?o.b[0]:o.b[1])+'</div>'+submit('Stretch')+'</form><form data-form="split" class="inline-form">'+input('split','Split at %',50,'type="number" min="1" max="99" step="any"')+submit('Split')+'</form>';
  }
  if(builderView&&o.construction==='mixed')body+='<form data-form="mixed">'+o.segments.map((sg,i)=>'<div class="mixed-segment">'+input('end'+i,'Section '+(i+1)+' ends at (%)',sg.t1*100,'type="number" min="1" max="100" step="any"')+select('construction'+i,'Built as',Object.fromEntries(Object.entries(types).filter(([k])=>k!=='mixed')),sg.construction)+'</div>').join('')+submit('Apply sections')+'</form>';
  return '<header><strong>'+esc(o.open?(names.length>1?names.join(' / ')+' · open':'Open edge'):title)+'</strong><small>'+dim(len)+'</small>'+close+'</header>'+pinsHTML(kind)+builder+openChips+carry+roofPostWallHTML({wall:o,kind,project:project(),catalog,esc})+note+joins+'<div class="menu-actions">'+(o.open?'':'<button data-action="wall-add:door">'+toolIcons.door+'Door</button><button data-action="wall-add:window">'+toolIcons.window+'Window</button>')+(kind==='exterior'||o.open?'':'<button data-action="split-wall">Split</button>')+(kind==='exterior'?'':deleteButton(kind))+'</div>'+(o.open&&kind!=='exterior'?'':exact(body,kind==='exterior'?'Exact length & position':'Exact position & length'));
 }
 if(kind==='room'){
  const area=num(polygonAreaFt2(o.polygon),0)+' ft²',xs=o.polygon.map(q=>q[0]),ys=o.polygon.map(q=>q[1]),use=o.use??'other';
  const typeButton='<button class="type-button" data-action="room-type" aria-expanded="'+roomTypeOpen+'" title="What this room is for"><svg viewBox="0 0 24 24" aria-hidden="true">'+roomTileIcons[use]+'</svg><span>'+esc(o.use?roomUseNames[o.use]:'Pick a type')+'</span><svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3"/></svg></button>';
  // A room labelled Garage on the ground floor, with an outside wall long enough and no garage door yet, offers one.
  const garageHere=o.use==='garage'&&(selection.level??level)===1&&garageWallFor(o)&&!(floor().openings??[]).some(d=>d.kind==='garage_door'&&openingWallOf(d)?.roomIds?.includes(o.id));
  const garageOffer=garageHere?'<button type="button" class="offer" data-action="add-garage-door">Add a garage door</button>':'';
  const types=roomTypeOpen?'<div class="type-tiles" role="group" aria-label="Room type">'+ROOM_USES.map(u=>'<button data-room-use="'+u+'" aria-pressed="'+(o.use===u)+'" title="'+roomUseNames[u]+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+roomTileIcons[u]+'</svg><span>'+roomUseNames[u]+'</span></button>').join('')+'</div>':'';
  return '<header>'+typeButton+close+'</header><p class="card-sub">'+dim(Math.max(...xs)-Math.min(...xs))+' × '+dim(Math.max(...ys)-Math.min(...ys))+' · '+area+'</p>'+types+garageOffer+pinsHTML(kind)+issue+'<input class="name-input" data-rename value="'+esc(o.name)+'" aria-label="Room name"><label class="check"><input type="checkbox" data-keep'+(o.locked?' checked':'')+'>'+(o.locked?lockIcon:'')+'Keep this size when the house changes</label><div class="menu-actions">'+deleteButton(kind)+'</div>';
 }
 if(kind==='zone'){
  const area=num(polygonAreaFt2(o.polygon),0)+' ft²';
  return '<header><strong>Kept open</strong><small>'+area+'</small>'+close+'</header>'+pinsHTML(kind)+'<input class="name-input" data-rename value="'+esc(o.name)+'" aria-label="Name"><p class="menu-note">No posts or walls go here. It resizes with the house.</p><div class="menu-actions">'+deleteButton(kind)+'</div>'+exact('<form data-form="zone" data-autosubmit class="auto-form"><input type="hidden" name="name" value="'+esc(o.name)+'"><div class="field-stack">'+input('headroom','Headroom under any beam (blank = beams may pass overhead)',o.minHeadroomIn===null?'':inputDim(o.minHeadroomIn))+'</div></form>','Headroom');
 }
 if(kind==='support'){
  const foot=builderView?'<div class="menu-actions"><span class="push"></span>'+details+'</div>':'';
  if(o.kind!=='beam_columns')return '<header><strong>Load-bearing wall</strong>'+close+'</header><p class="menu-note">'+(o.id.startsWith('auto-')?'Placed by the app to hold up '+(o.supportedFloor==='roof'?'the roof':'the floor above')+'.':'Kept from the imported design.')+'</p>'+foot;
  return beamCardHTML(o,close)+foot;
 }
 if(kind==='opening'){
  const names={door:'Door',double_door:'Double door',garage_door:'Garage door',window:'Window'},info=styleInfo(o),presets=info.widths,heights=info.heights;
  const w=openingWallOf(o),len=w?Math.hypot(w.b[0]-w.a[0],w.b[1]-w.a[1]):o.width,along=o.axis==='x'?0:1,pos=w?o.center[along]-Math.min(w.a[along],w.b[along]):0;
  const chips=(key,values,fmt=dim)=>'<div class="chips">'+values.map(v=>'<button data-opening="'+key+':'+v+'" aria-pressed="'+(Math.abs(o[key]-v)<.01)+'">'+fmt(v)+'</button>').join('')+'</div>';
  let h='<header><strong>'+styleShort(o)+'</strong><small>'+dim(o.width)+' × '+dim(o.height)+'</small>'+close+'</header><p class="menu-note">Drag it along the wall, or onto another wall.</p>';
  // The look is the owner's pick, as picture tiles; the sizes that go with it are the chips below.
  const garageOk=(selection.level??level)===1&&w?.source==='exterior';
  h+=openingStyleTiles(o,{garageOk,tile});
  h+='<p class="mini-label">Width</p>'+chips('width',presets);
  if(o.kind==='garage_door'||o.kind==='window'||['sliding','french'].includes(openingStyle(o)))h+='<p class="mini-label">Height</p>'+chips('height',heights);
  if(o.kind==='window')h+='<p class="mini-label">Sill height</p>'+chips('sill',[12,24,36,48]);
  if(o.kind==='door'&&openingStyle(o)!=='sliding'||openingStyle(o)==='casement')h+='<p class="mini-label">Hinge · swing</p><div class="chips"><button data-opening="hinge:left" aria-pressed="'+(o.hinge==='left')+'">Left</button><button data-opening="hinge:right" aria-pressed="'+(o.hinge==='right')+'">Right</button><span class="chip-gap"></span><button data-opening="swing:in" aria-pressed="'+(o.swing==='in')+'">Opens in</button><button data-opening="swing:out" aria-pressed="'+(o.swing==='out')+'">Opens out</button></div>';
  if(o.kind==='double_door')h+='<p class="mini-label">Swing</p><div class="chips"><button data-opening="swing:in" aria-pressed="'+(o.swing==='in')+'">Opens in</button><button data-opening="swing:out" aria-pressed="'+(o.swing==='out')+'">Opens out</button></div>';
  h+='<p class="mini-label">Position along the wall</p><input type="range" data-opening-position min="'+(o.width/2+1)+'" max="'+(len-o.width/2-1)+'" step="1" value="'+pos+'" aria-label="Position along the wall">';
  return h+'<div class="menu-actions">'+deleteButton(kind)+'</div>'+exact('<form data-form="opening" data-autosubmit class="auto-form"><div class="field-grid">'+field('width','Width',o.width)+field('height','Height',o.height)+(o.kind==='window'?field('sill','Sill height',o.sill):'')+'</div></form>','Exact size');
 }
 if(kind==='stair'){
  const g=stairGeometry(project().shell,selection.level,o),inch=n=>formatFeetInches(n).replace(/^0′ /,'');
  // Shapes the rise rules out say why; shapes that only need room are tried on click and slid to where they fit.
  const blocked=STAIR_SHAPES.map(shape=>[shape,shape===g.shape?null:stairShapeProblem(project().shell,selection.level,{...o,shape,landingAt:undefined})]).filter(x=>x[1]);
  const landingOK=at=>at>=2&&at<=g.risers-2&&!stairShapeProblem(project().shell,selection.level,{...o,landingAt:at});
  return '<header><strong>Stairs</strong><small>Floor '+selection.level+' to '+(selection.level+1)+'</small>'+close+'</header>'+issue+'<p class="menu-note">'+g.risers+' steps · '+inch(g.riserIn)+' rise · '+inch(g.treadIn)+' tread. Drag to move.</p>'+
   '<p class="mini-label">Shape</p><div class="chips">'+STAIR_SHAPES.map(shape=>{const why=blocked.find(x=>x[0]===shape)?.[1];return '<button data-stair="shape:'+shape+'" aria-pressed="'+(g.shape===shape)+'"'+(why?' disabled title="'+esc(why)+'"':'')+'>'+stairShapeNames[shape]+'</button>';}).join('')+'</div>'+
   blocked.map(([shape,why])=>{
    // Too tall to climb in one flight: say how tall it may be, and offer to lower the ceiling and go straight in one step.
    if(shape==='straight'&&/needs a landing/.test(why)){const cap=straightCeilingIn(selection.level);
     return '<div class="stair-fix"><p class="menu-note">One straight flight can climb at most 12′ 7″; this stair climbs '+inch(g.floorToFloorIn)+'. A straight stair needs a floor '+selection.level+' ceiling of '+dim(cap)+' or lower (now '+dim(project().shell.storyHeights[selection.level-1])+').</p><button data-stair="straight-ceiling:'+cap+'">Lower the ceiling to '+dim(cap)+' and go straight</button></div>';}
    return '<p class="menu-note">'+stairShapeNames[shape]+': '+esc(why)+'</p>';}).join('')+
   (g.landingAt?'<p class="mini-label">Landing</p><div class="chips stair-landing"><button data-stair="landing:'+(g.landingAt-1)+'"'+(landingOK(g.landingAt-1)?'':' disabled')+'>↓ Lower</button><span>Step '+g.landingAt+' of '+(g.risers-1)+'</span><button data-stair="landing:'+(g.landingAt+1)+'"'+(landingOK(g.landingAt+1)?'':' disabled')+'>↑ Higher</button></div>':'')+
   '<p class="mini-label">Width</p><div class="chips">'+[36,42,48].map(w=>'<button data-stair="width:'+w+'" aria-pressed="'+(Math.abs(o.width-w)<.01)+'">'+dim(w)+'</button>').join('')+'</div>'+
   '<div class="menu-actions"><button data-stair="turn">Turn</button><button data-stair="flip">Reverse</button>'+deleteButton(kind)+'</div>';
 }
 if(kind==='column')return '<header><strong>Column</strong><small>'+dim(o.width)+' × '+dim(o.depth)+'</small>'+close+'</header>'+pinsHTML(kind)+'<div class="menu-actions">'+deleteButton(kind)+'</div>'+exact('<form data-form="column" data-autosubmit class="auto-form"><div class="field-grid">'+field('x','Position X',o.point[0])+field('y','Position Y',o.point[1])+input('width','Width (in)',o.width)+input('depth','Depth (in)',o.depth)+'</div><div class="field-stack">'+checkbox('locked','Lock it so suggestions leave it alone',o.locked)+'</div></form>');
 // A panel of the house: homeowners are pointed to the design step that shapes it.
 const app=o.application,piece=current().built.model.pieces.find(p=>p.id===o.id),s=project().shell;
 if(piece?.exposedAreaId)return openTopCard(piece,close,details);
 if(o.hipRole)return roofFramingCardHTML({part:o,project:project(),built:current().built,catalog,close,details,dim,esc});
 const step=app==='roof'?['roof','Roof',s.roof[0].toUpperCase()+s.roof.slice(1)+(s.roof==='flat'?'':' · '+pitchText(s.pitch)),'Change the roof']:['floor','balcony'].includes(app)?['floors','Floor','','Change floors']:['beam','column','bearing_wall'].includes(app)?null:['size','Outside wall',dim(s.length)+' × '+dim(s.width),'Change the size'];
 if(!step)return '<header><strong>'+esc(partNames[app]??'Support')+'</strong>'+close+'</header><p class="menu-note">Placed by the app to hold up the house. It moves by itself when you change the house.</p>'+(builderView?'<div class="menu-actions"><span class="push"></span>'+details+'</div>':'');
 return '<header><strong>'+esc(step[1])+'</strong>'+(step[2]?'<small>'+esc(step[2])+'</small>':'')+close+'</header>'+(builderView&&piece?'<div class="builder-line"><strong>'+esc((layups[piece.layup]??'')+' · '+(piece.sku??'no stock panel fits'))+'</strong></div>':'')+'<div class="menu-actions"><button data-category="'+step[0]+'">'+esc(step[3])+'</button><span class="push"></span>'+details+'</div>';
}
const issueIcon='<svg class="issue-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2 15 14H1z"/><path d="M8 6.5v3.5M8 12v.3"/></svg>';
const toolIcons={door:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V3h11v18M5 21h14M13 12h.5"/></svg>',window:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM12 4v16M4 12h16"/></svg>'};
// One quiet "about $X to $Y" under the card's title, from the same price table as the house total.
function withObjectPrice(html){
 if(!priceData)return html;
 const line=objectPriceHTML(objectPrice(selection.kind,object(),{project:project(),built:current().built,level:selection.level??level},priceData));
 return line?html.replace('</header>','</header>'+line):html;
}
function renderObjectMenu(){
 const el=$('objectMenu');
 if(!session||!menuOpen||!selection||!object()||detailsOpen||!navTools.includes(tool)){el.hidden=true;return;}
 patchHTML(el,withObjectPrice(objectMenuHTML()));el.classList.toggle('holding',hold?.id===selection.id);el.hidden=false;positionObjectMenu();
}
// Beside the object, never on top of it: right, left, below, then above its on-screen outline, inside the
// area the view bar, the dock and the summary leave free. If no side fits, the card docks at the top left
// and a leader line points at the object.
function positionObjectMenu(){
 const el=$('objectMenu'),leader=$('leaderLine');if(!canvas||el.hidden||!selection){leader.hidden=true;return;}
 const stage=$('canvasStage').getBoundingClientRect(),o=canvas.getState().architecturalObjects?.find(o=>o.id===selection.id);
 const pts=(o?.points?.length?o.points:o?.a?[o.a,o.b,...(o.bottom??[])]:o?.center?[o.center]:lastPointer?[lastPointer]:[]).map(p=>[p[0]-stage.left,p[1]-stage.top]);if(!pts.length)return;
 const box={x0:Math.min(...pts.map(p=>p[0])),x1:Math.max(...pts.map(p=>p[0])),y0:Math.min(...pts.map(p=>p[1])),y1:Math.max(...pts.map(p=>p[1]))},w=el.offsetWidth||290,h=el.offsetHeight||160,gap=16;
 const free=freeArea(),fits=([x,y])=>x>=free.left&&x+w<=free.right&&y>=free.top&&y+h<=free.bottom&&!blockedBy([x,y,w,h]);
 const cy=Math.max(free.top,Math.min(free.bottom-h,(box.y0+box.y1)/2-h/2)),cx=Math.max(free.left,Math.min(free.right-w,(box.x0+box.x1)/2-w/2));
 const spots=[[box.x1+gap,cy],[box.x0-gap-w,cy],[cx,box.y1+gap],[cx,box.y0-gap-h]];
 let spot=spots.find(fits),docked=false;
 if(!spot){spot=[free.left,free.top];docked=true;}
 el.style.left=spot[0]+'px';el.style.top=spot[1]+'px';el.classList.toggle('docked',docked);
 leader.hidden=!docked;
 if(docked){const line=leader.querySelector('line'),c=[(box.x0+box.x1)/2,(box.y0+box.y1)/2];Object.assign(leader.style,{left:0,top:0,width:stage.width+'px',height:stage.height+'px'});line.setAttribute('x1',spot[0]+w);line.setAttribute('y1',spot[1]+24);line.setAttribute('x2',c[0]);line.setAttribute('y2',c[1]);}
}
// The part of the canvas no floating control covers, in stage coordinates.
const MODE_BAND=50;
function freeArea(){
 const stage=$('canvasStage').getBoundingClientRect(),r=id=>{const e=typeof id==='string'?$(id):id;if(!e||e.hidden||!e.offsetParent)return null;const b=e.getBoundingClientRect();return b.width?{left:b.left-stage.left,top:b.top-stage.top,right:b.right-stage.left,bottom:b.bottom-stage.top}:null;};
 // The mode bar's band is always kept clear, so picking a tool never moves the camera.
 const bar=r('viewBar'),dock=r($('toolDock'));
 return {left:12,top:Math.max(12,(bar?.bottom??12)+MODE_BAND),right:stage.width-12,bottom:Math.min(stage.height-12,(dock?.top??stage.height)-10)};
}
function blockedBy([x,y,w,h]){const stage=$('canvasStage').getBoundingClientRect(),card=$('summaryCard').getBoundingClientRect();if(!card.width)return false;const c={left:card.left-stage.left-8,top:card.top-stage.top-8,right:card.right-stage.left+8,bottom:card.bottom-stage.top+8};return x<c.right&&x+w>c.left&&y<c.bottom&&y+h>c.top;}
function renderInspector(){
 if(!session)return;const o=object(),kind=selection?.kind,drawing=!navTools.includes(tool),card=$('selectionCard');
 // The side panel holds builder detail only (asked for with Details…), or exact coordinates while drawing.
 card.hidden=!((o&&detailsOpen&&builderView)||(drawing&&exactOpen));renderObjectMenu();updateSidePanel();
 if(card.hidden){patchHTML($('inspectorBody'),'');return;}
 const ownerLevel=selection?.level??level;
 $('inspectorEyebrow').textContent=drawing?'Floor '+level:kind==='part'?'Panel':kind==='support'?'Support':'Floor '+ownerLevel;
 $('inspectorTitle').textContent=drawing?{room:'Draw a room',wall:'Draw a wall',column:'Place a column',zone:'Keep an area open',door:'Add a door',double_door:'Add a double door',garage_door:'Add a garage door',window:'Add a window'}[tool]:kind==='support'?supportName(o):kind==='part'?(partNames[o.application]??'Physical piece'):kind==='wall'||kind==='exterior'?'How this wall is built':'Details';
 $('inspectorClose').title=drawing?'Stop drawing · Esc':'Done · Esc';
 let html=drawForm();
 if(o&&!drawing){
  if(kind==='wall'||kind==='exterior'){
   const stories=project().architecture.floors.length,carries=(selection.level??level)<stories?'the floor above':'the roof';
   const what=kind==='exterior'?'CLT outside wall — part of the shell':o.open?'Open edge — no wall'+(beamAlongEdge(project(),selection.level??level,o)?', a beam above':''):o.bearing==='candidate'?({clt:'Load-bearing CLT wall',framed:'Load-bearing stud wall'}[o.construction])+' — carries '+carries:'Stud wall — doesn’t carry the structure';
   if(kind!=='exterior'&&o.open)html+='<section class="inspector-section auto-built"><h3>Built as</h3><p><strong>'+esc(what)+'</strong></p></section>';
   else if(kind!=='exterior')html+='<section class="inspector-section auto-built"><h3>Built as</h3><p><strong>'+esc(what)+'</strong> · '+(o.locked?'🔒 set by hand':'Auto')+'</p><div class="construction-options">'+Object.entries(types).map(([value,label])=>'<button data-construction="'+value+'" aria-pressed="'+(o.locked&&o.construction===value)+'"><span class="construction-dot color-'+value+'"></span>'+label+'</button>').join('')+'</div>'+(o.locked?'<div class="button-row">'+action('release-wall','Unlock · let the app decide')+'</div>':'')+'</section>';
   else html+='<section class="inspector-section auto-built"><p><strong>'+esc(what)+'</strong> · Auto</p></section>';
  }else if(kind==='support')html+=supportHTML(o);
  else if(kind==='part')html+=physicalHTML(o);
  if(kind==='support')html+='<div class="button-row">'+action('delete','Delete','class="danger"')+'</div>';
  html+='<details data-object-detail><summary>Reference ID</summary><p class="object-id">'+esc(o.id)+'</p></details>';
 }
 if(!drawing&&inspection==='floor'){
  html+='<details class="inspector-section" data-floor-objects><summary>Everything on Floor '+level+'</summary><div class="object-list">';
  for(const [k,list] of [['room',floor().rooms],['wall',floor().walls],['column',floor().columns],['zone',floor().zones],['support',getFloorSupports(project(),level)]]){
   for(const item of list)html+='<button data-select="'+esc(item.id)+'" data-kind="'+(k==='wall'&&item.source==='exterior'?'exterior':k)+'" aria-pressed="'+(item.id===selection?.id)+'">'+esc(k==='support'?supportName(item):item.name??(k==='column'?'Column':(item.source==='exterior'?'Outside · ':'')+types[item.construction]))+'</button>';
  }
  html+='</div></details>';
 }
 patchHTML($('inspectorBody'),html);
}
function openDrawer(name){name=name==='files'?'files':null;drawer=name;renderDrawer();document.querySelectorAll('[data-drawer]').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.drawer===name)));$('drawer').hidden=!name;}
function renderDrawer(){
 if(!drawer||!session)return;
 $('drawerTitle').textContent='File';
 patchHTML($('drawerBody'),filesHTML());
}
const shapeIcons={rectangle:'<svg viewBox="0 0 20 14" aria-hidden="true"><path d="M2 2h16v10H2z"/></svg>',l:'<svg viewBox="0 0 20 14" aria-hidden="true"><path d="M2 2h16v6h-6v4H2z"/></svg>',stepped:'<svg viewBox="0 0 20 14" aria-hidden="true"><path d="M2 2h16v3h-4v4h4v3H2z"/></svg>'};
const roofIcons={gable:'<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M3 15V8l10-6 10 6v7z"/></svg>',shed:'<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M3 15V4l20 5v6z"/></svg>',flat:'<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M3 15V5h20v10z"/></svg>',hip:'<svg viewBox="0 0 26 16" aria-hidden="true"><path d="M3 15V9l6-6h8l6 6v6z"/></svg>'};
// ---- Customizer: the person shapes the house; construction is chosen automatically. ----
const categories=[
 ['size','Shape','<path d="M3 8h18v8H3zM7 8v3m4-3v4m4-4v3"/>'],
 ['floors','Floors','<path d="M4 20h16M4 14h16M4 8h16M6 20V8l6-5 6 5v12"/>'],
 ['roof','Roof','<path d="M2 12 12 4l10 8M5 10v10h14V10"/>'],
 ['porch','Porch','<path d="M3 20h18M5 20V9h14v11M5 9l7-5 7 5M9 20v-6h6v6"/>'],
 ['look','Look','<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2.2-.9 2.2-2 0-.6-.3-1-.6-1.4-.3-.3-.5-.7-.5-1.2 0-1.1.9-2 2-2H18a3.5 3.5 0 0 0 3.5-3.5C21.5 6.6 17.3 3 12 3zM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01"/>'],
 ['rooms','Rooms','<path d="M4 4h16v16H4zM4 12h8v8M12 4v8h8"/>'],
];
// Builder view adds one step: how the app is building the house. Homeowners never see it.
const buildStep=['build','Build','<path d="M14 6a4 4 0 0 0 5 5l-8 8a2 2 0 0 1-3-3zM5 4l3 3M3 8l2-1 1-2"/>'];
const buildTabs=[['decisions','Decisions'],['overrides','Overrides'],['parts','Parts'],['loads','Loads'],['notes','Notes']];
const tile=(attr,label,pressed,icon='',title='')=>'<button type="button" class="tile" '+attr+' aria-pressed="'+pressed+'"'+(title?' title="'+esc(title)+'"':'')+'>'+icon+'<span>'+esc(label)+'</span></button>';
const roofTileIcons={gable:'<svg viewBox="0 0 40 26" aria-hidden="true"><path d="M4 24V13L20 3l16 10v11z"/></svg>',shed:'<svg viewBox="0 0 40 26" aria-hidden="true"><path d="M4 24V6l32 8v10z"/></svg>',flat:'<svg viewBox="0 0 40 26" aria-hidden="true"><path d="M4 24V9h32v15z"/></svg>',hip:'<svg viewBox="0 0 40 26" aria-hidden="true"><path d="M4 24V14l9-9h14l9 9v10z"/></svg>'};
const floorIcon=n=>'<svg viewBox="0 0 28 30" aria-hidden="true">'+Array.from({length:n},(_,i)=>'<rect x="5" y="'+(24-i*6)+'" width="18" height="5" rx="1"/>').join('')+'<path d="M3 '+(23-(n-1)*6)+'l11-6 11 6"/></svg>';
const ridgeIcon=axis=>'<svg viewBox="0 0 40 26" aria-hidden="true"><rect x="4" y="4" width="32" height="18" rx="1"/><path d="'+(axis==='length'?'M6 13h28':'M20 6v14')+'" stroke-width="2.2"/></svg>';
const sliderRanges={length:[144,720,1],width:[120,480,1],pitch:[1,18,.5],eaveOverhang:[0,60,1],rakeOverhang:[0,36,1],height:[84,168,1],recessDepth:[12,120,1],recessStart:[0,600,1],recessWidth:[24,600,1]};
const pitchText=v=>num(v,1)+' / 12';
// Size guidance, from the background sweeps: every size slider can round down to the nearest size that needs
// fewer panels, or up to the largest size that needs the same panels. Builders also see counts on the track.
let movedKeys=[];
function guidance(key){
 const sw=sweeps[key],spec=sliderSpec(project().shell,key);
 if(!sw||!spec||sw.signature!==builderSignature(project()))return null;
 return {spec,...sliderGuidance(spec,sw)};
}
const isPitchKey=key=>/(^|:)pitch$/.test(key),sliderFmt=key=>isPitchKey(key)?pitchText:dim;
const fewerPanels=n=>n+' fewer panel'+(n===1?'':'s');
function sweepNote(key){
 const g=guidance(key);if(!g?.current)return '';const fmt=sliderFmt(key),pts=sweeps[key].points.filter(p=>p.buildable!==null);
 const v=g.spec.value,down=[...pts].reverse().find(p=>p.value<v&&p.buildable&&p.panels<g.current.panels),up=pts.find(p=>p.value>v&&(p.panels!==g.current.panels||p.buildable!==g.current.buildable));
 const parts=[];
 if(down)parts.push('<button type="button" class="jump" data-commit="'+key+':'+down.value+'">'+fmt(down.value)+' → '+down.panels+' panels</button>');
 if(up)parts.push(up.buildable?'<span>'+fmt(up.value)+' → '+up.panels+' panels</span>':'<span class="limit">past '+fmt(up.value)+' can’t be built</span>');
 return parts.length?'<p class="slider-jumps">'+parts.join('')+'</p>':'';
}
const bandColors={builder:{less:'#cfe3cc',same:'#dfe4d9',more:'#ead9b8',blocked:'#e9c2ae'}};
function bandStyle(key,min,max){
 const g=guidance(key);if(!g?.bands.length)return '';const at=v=>((v-min)/(max-min)*100).toFixed(2)+'%',c=bandColors.builder,stops=['#e3e7dd 0%','#e3e7dd '+at(g.bands[0].from)];
 for(const b of g.bands)stops.push(c[b.rel]+' '+at(b.from),c[b.rel]+' '+at(b.to));
 stops.push('#e3e7dd '+at(g.bands.at(-1).to),'#e3e7dd 100%');
 return '--band:linear-gradient(90deg,'+stops.join(',')+')';
}
// Two buttons under a size slider, in words: round down to fewer panels, round up to use the panels fully.
// The row keeps its height while the sweep runs, so the panel does not jump when the answers arrive.
function roundHTML(key,g){
 if(/^recessStart/.test(key))return '';
 if(!g?.current?.buildable)return '<div class="slider-round" aria-hidden="true"></div>';
 const fmt=sliderFmt(key),{down,up,full}=g.round;
 const button=(cls,value,arrow,note,title)=>'<button type="button" class="'+cls+'" data-commit="'+key+':'+value+'" title="'+esc(title)+'" aria-label="'+esc(fmt(value)+', '+title)+'"><span aria-hidden="true">'+arrow+'</span> <strong>'+esc(fmt(value))+'</strong> <small>'+esc(note)+'</small></button>';
 const left=down?button('round-down',down.value,'↓',fewerPanels(down.panelsSaved),'Round down: '+fewerPanels(down.panelsSaved)):'';
 const right=full?'<span class="round-full" title="The largest size these panels allow"><span aria-hidden="true">✓</span> <strong>'+esc(fmt(g.spec.value))+'</strong> <small>panels fully used</small></span>':up?button('round-up',up.value,'↑','same panels','Round up: the largest size with the same panels'):'';
 return '<div class="slider-round">'+left+right+'</div>';
}
function slider(key,label,value,{min,max,step,fmt=dim,limits=null}){
 // A typed value past the slider's usual range widens it, so the thumb never pins at the end.
 const hi=Math.max(max,value),lo=Math.min(min,value),v=Math.min(hi,Math.max(lo,value)),g=guidance(key);
 const extra=builderView?sweepNote(key):'';
 return '<div class="slider" data-key="'+key+'"><div class="slider-head"><label for="s-'+key+'">'+esc(label)+'</label><button type="button" class="slider-value" data-edit="'+key+'" title="Type an exact value">'+esc(fmt(value))+'</button></div><div class="slider-track"><input id="s-'+key+'" type="range" data-slider="'+key+'" min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+v+'" style="'+(builderView?bandStyle(key,lo,hi):'')+'"></div>'+(builderView?'':extra)+(limits?'<div class="slider-limits"><span>'+esc(limits[0])+'</span><span>'+esc(limits[1])+'</span></div>':'')+(builderView?extra:roundHTML(key,g))+'</div>';
}
// Picture tiles: a small plan of the house with the porch cut into its end, and an elevation for balconies.
const porchIcon=(kind,end)=>{const x=end==='front'?4:28;let d='M4 4h32v18H4z';const cut=kind==='none'?'':kind==='full'?'<rect x="'+x+'" y="4" width="8" height="18" class="cut"/><path d="M'+(end==='front'?5:35)+' 6v14" class="post"/>':'<rect x="'+x+'" y="4" width="8" height="9" class="cut"/><path d="M'+(end==='front'?5:35)+' 6v5" class="post"/>';return '<svg viewBox="0 0 40 26" aria-hidden="true"><path d="'+d+'"/>'+cut+'</svg>';};
const balconyIcon=(at,stories)=>{const h=Math.min(4,stories),fh=18/h;let g='<path d="M8 24V'+(24-h*fh)+'h24V24z"/>';for(let i=1;i<h;i++)g+='<path d="M8 '+(24-i*fh)+'h24" class="thin"/>';if(at)g+='<path d="M32 '+(24-(at-1)*fh)+'h5M37 '+(24-(at-1)*fh)+'v-4h-5" class="rail"/>';return '<svg viewBox="0 0 40 26" aria-hidden="true">'+g+'</svg>';};
const roomTileIcons={living:'<path d="M3 15h18v4H3zM5 15v-4h14v4M7 11V8h10v3"/>',kitchen:'<path d="M4 4h16v16H4zM4 9h16M9 13h.5M15 13h.5"/>',dining:'<path d="M5 9h14M7 9v10M17 9v10M9 5h6"/>',bedroom:'<path d="M3 18v-7h18v7M3 14h18M6 11V8h5v3"/>',bath:'<path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM7 12V6a2 2 0 0 1 4 0"/>',office:'<path d="M4 17h16M6 17V9h12v8M9 13h6"/>',garage:'<path d="M3 20V9l9-5 9 5v11M7 20v-7h10v7M7 16h10"/>',closet:'<path d="M6 3h12v18H6zM12 3v18M10 12h.5M14 12h.5"/>',laundry:'<path d="M5 3h14v18H5zM12 15a3 3 0 1 0 0-.1M8 6h2"/>',other:'<path d="M4 4h16v16H4z"/>'};
function categoryHTML(){
 const p=project(),s=p.shell,stories=s.storyHeights.length,perFloor=floorAreaFt2(s,level),total=totalAreaFt2(s);
 if(category==='build')return '<h2>Build</h2><p class="builder-intro">How the app is building this house. Homeowners never see this step.</p><div class="segmented build-tabs" role="tablist">'+buildTabs.map(([k,t])=>'<button type="button" role="tab" data-build-tab="'+k+'" aria-pressed="'+(buildTab===k)+'">'+t+(k==='overrides'&&overrideCount()?' <small>'+overrideCount()+'</small>':'')+'</button>').join('')+'</div>'+(buildTab==='decisions'?'<div id="recommendation" class="suggestion" aria-label="Suggestion" hidden></div>':'')+'<div id="buildBody"></div>';
 if(category==='size'){
  const verts=s.footprint?.vertices?.length??4,shape=verts===4?'rectangle':verts===6?'l':verts===8?'stepped':'custom';
  return '<h2>Shape</h2><div class="area-readout"><strong>'+num(total,0)+'</strong><span>ft²'+(stories>1?' on '+stories+' floors':'')+'</span></div>'+
   slider('length','Length',s.length,{min:144,max:720,step:3,limits:['12′','60′']})+slider('width','Width',s.width,{min:120,max:480,step:3,limits:['10′','40′']})+
   '<h3>Outline</h3><div class="tiles three">'+[['rectangle','Box'],['l','L-shape'],['stepped','Stepped']].map(([k,t])=>tile('data-shape="'+k+'"',t,shape===k,shapeIcons[k].replace('viewBox="0 0 20 14"','viewBox="0 0 20 14" class="tile-icon"'))).join('')+'</div>';
 }
 if(category==='floors'){
  return '<h2>Floors</h2><div class="tiles four">'+[1,2,3,4].map(n=>tile('data-set="stories:'+n+'"',n+(n===1?' floor':' floors'),stories===n,floorIcon(n))).join('')+'</div><h3>Ceiling heights</h3>'+
   s.storyHeights.map((h,i)=>slider('height'+i,'Floor '+(i+1),h,{min:84,max:168,step:1,limits:['7′','14′']})).join('')+stairsHTML()+floorOutlinesHTML();
 }
 if(category==='roof'){
  // A house with roof wings shows the roof as parts: the main roof and each wing (builder-roof-wings-ui.mjs).
  const wings=roofWingsHTML(s,roofWing,{tile,slider,esc,pitchText,roofTileIcons,ridgeIcon});if(wings)return wings;
  let h='<h2>Roof</h2><div class="tiles four">'+['gable','hip','shed','flat'].map(k=>tile('data-set="roof:'+k+'"',k[0].toUpperCase()+k.slice(1),s.roof===k,roofTileIcons[k])).join('')+'</div>';
  if(s.roof!=='flat')h+=slider('pitch','Steepness',s.pitch,{min:1,max:18,step:.5,fmt:pitchText,limits:['Low','Steep']});
  if(s.roof!=='flat')h+='<h3>'+(s.roof==='shed'?'Slope':'Ridge')+'</h3><div class="tiles two">'+[['length','Along the house'],['width','Across the house']].map(([a,t])=>tile('data-set="ridge:'+a+'"',t,s.ridge===a,ridgeIcon(a))).join('')+'</div>';
  // Sterling design manual p.35: overhangs up to about 5′ in a panel's strong direction and 3′ in its weak direction.
  h+='<h3>Overhangs</h3>'+slider('eaveOverhang','Eaves',s.eaveOverhang,{min:0,max:60,step:1,limits:['None','5′']});
  if(s.roof!=='hip')h+=slider('rakeOverhang',s.roof==='flat'?'Ends':'Gable ends',s.rakeOverhang,{min:0,max:36,step:1,limits:['None','3′']});
  return h;
 }
 if(category==='porch'){
  let h='<h2>Porch</h2>';
  for(const end of ['front','back']){
   // A balcony open to the sky is floor outlines; porchSpec reads it like a setback (porch-outlines.mjs).
   const r=porchSpec(s,end),len=endLength(s);
   h+='<section class="porch-end"><h3>'+(end==='front'?'Front':'Back')+'</h3><div class="tiles three">'+tile('data-set="porch-'+end+':none"','None',!r,porchIcon('none',end))+tile('data-set="porch-'+end+':full"','Full width',Boolean(r&&!r.segment),porchIcon('full',end))+tile('data-set="porch-'+end+':part"','Part width',Boolean(r?.segment),porchIcon('part',end))+'</div>';
   if(r){
    h+=slider('recessDepth-'+end,'Depth',r.depth,{min:12,max:Math.max(24,Math.min(144,(s.ridge==='length'?s.length:s.width)/2)),step:1});
    if(r.segment)h+=slider('recessStart-'+end,'Starts at',r.segment.start,{min:0,max:Math.max(1,len-24),step:1})+slider('recessWidth-'+end,'Width',r.segment.width,{min:24,max:len,step:1});
    // Under the setback: an open porch, or rooms below with a balcony over them.
    if(stories>1)h+=porchBelowCard(end,r,stories);
    if(!r.startFloor)h+='<p class="mini-label">Balcony above</p>'+(stories>1?'<div class="tiles four">'+tile('data-set="balcony-'+end+':0"','None',!r.balconyFloor,balconyIcon(0,stories))+s.storyHeights.slice(1).map((_,i)=>tile('data-set="balcony-'+end+':'+(i+2)+'"','Floor '+(i+2),r.balconyFloor===i+2,balconyIcon(i+2,stories))).join('')+'</div>':'<p class="note">Add a second floor to put a balcony here.</p>');
   }
   h+='</section>';
  }
  return h;
 }
 if(category==='look')return lookStepHTML({look:lookOf(p),features:lookFeatures(p),tile});
 // Rooms come from walls: the person draws walls, and every space they close in is a room. A room's name and type
 // are only its label, picked by clicking the room.
 const f=floor(),roomArea=f.rooms.reduce((n,r)=>n+polygonAreaFt2(r.polygon),0);
 let h='<h2>Rooms'+(p.architecture.floors.length>1?' · floor '+level:'')+'</h2><p class="rooms-intro">Draw walls on the plan. Every space they close in becomes a room; click it to name it.</p><div class="button-row draw-tools"><button type="button" class="primary" data-tool="wall" aria-pressed="'+(tool==='wall')+'">Draw walls</button><button type="button" data-tool="room" aria-pressed="'+(tool==='room')+'" title="Drag corner to corner for four walls at once">Box of walls</button></div>';
 // Supports wait here until the owner asks: beams drawn by hand stay, and the planner fills in around them on click.
 const stale=supportsPaused&&!currentSolve(),planning=solveBusy&&!supportsPaused,waiting=stale?supportsWaiting():null;
 h+='<div class="supports-hold"><h3>Supports</h3><p class="menu-note">'+(planning?'Planning the supports…':stale?'Waiting for you: what you change here isn’t planned yet.'+waiting+' Draw beams where you want them, then Plan supports fits the rest around them.':'Planned for this layout. While you’re in Rooms they wait for you, so draw beams where you want them first.')+'</p>'+
  '<div class="button-row"><button type="button" data-tool="beam" aria-pressed="'+(tool==='beam')+'">Draw a beam</button>'+(level<p.architecture.floors.length?'<button type="button" data-tool="stair" aria-pressed="'+(tool==='stair')+'">'+(getFloor(p,level).stairs?.length?'Add a stair':'Place a stair')+'</button>':'')+'<button type="button" data-action="plan-supports"'+(stale?' class="primary"':'')+(planning?' disabled':'')+'>Plan supports</button></div></div>';
 h+='<h3>On this floor</h3>'+(f.rooms.length||f.zones.length?'<div class="item-list">'+f.rooms.map(r=>{const issue=notices().some(n=>n.objectIds.length===1&&n.objectIds[0]===r.id);return '<button data-select="'+esc(r.id)+'" data-kind="room" aria-pressed="'+(selection?.id===r.id)+'"'+(r.locked?' title="Keeps its size when the house changes"':issue?' title="Needs a look"':'')+'><span>'+(issue?issueIcon:r.locked?lockIcon:'')+esc(r.name)+'</span><small>'+num(polygonAreaFt2(r.polygon),0)+' ft²'+(r.use?'':' · pick a type')+'</small></button>';}).join('')+f.zones.map(z=>'<button data-select="'+esc(z.id)+'" data-kind="zone" class="open-item" aria-pressed="'+(selection?.id===z.id)+'"><span>'+esc(z.name)+'</span><small>kept open</small></button>').join('')+'</div><p class="rooms-total"><span>Rooms</span><span>'+num(roomArea,0)+' of '+num(perFloor,0)+' ft²</span></p>':'<p class="empty">Pick a room above, then drag across the plan.</p>');
 return h;
}
const plyOptions=(key,label)=>{const s=project().shell,locked=project().construction?.locks?.[key];return '<div class="expert-row"><span>'+label+'<small>now '+layupShort[s[key]]+'-ply'+(locked?' · 🔒 set by hand':'')+'</small></span><div class="segmented">'+[['auto','Auto'],['TL300S','3-ply'],['TL500S','5-ply'],['TL700S','7-ply']].map(([v,t])=>'<button type="button" data-expert="'+key+':'+v+'" aria-pressed="'+(v==='auto'?!locked:locked&&s[key]===v)+'">'+t+'</button>').join('')+'</div></div>';};
const layupShort={TL300S:'3',TL500S:'5',TL700S:'7'};
function expertHTML(part='all'){
 const p=project(),s=p.shell,locks=p.construction?.locks??{},loads=s.supportLayout.loads,r=p.requirements,stories=s.storyHeights.length;
 const choice=(key,options,value)=>'<div class="segmented">'+options.map(([v,t])=>'<button type="button" data-expert="'+key+':'+v+'" aria-pressed="'+(String(value)===String(v))+'">'+t+'</button>').join('')+'</div>';
 let h='<section class="builder-section"><h3>Panel types <small>Auto, or pick one to lock it</small></h3>'+plyOptions('wallPly','Walls')+(stories>1?plyOptions('floorPly','Floors'):'')+plyOptions('roofPly','Roof');
 if(stories>1)h+='<div class="expert-row"><span>Floor panels run</span>'+choice('floorAxis',[['auto','Auto'],['length','Length'],['width','Width']],locks.floorAxis?s.floorAxis:'auto')+'</div>';
 if(s.roof==='flat')h+='<div class="expert-row"><span>Roof panels run</span>'+choice('ridge',[['auto','Auto'],['width','Length'],['length','Width']],locks.ridge?s.ridge:'auto')+'</div>';
 if(part==='panels')return h+'</section>';
 if(part==='loads')h='';else h+='</section>';
 h+='<section class="builder-section"><h3>Design loads <small>Austin residential defaults</small></h3><div class="field-grid">'+
  '<label>Floor live (psf)<select data-load="livePsf"><option value="">Default (40)</option>'+[40,50,60,80,100,125,150].map(v=>'<option'+(loads.livePsf===v?' selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
  '<label>Floor dead (psf)<select data-load="superimposedDeadPsf"><option value="">Default (20)</option>'+[20,30,40,50,60].map(v=>'<option'+(loads.superimposedDeadPsf===v?' selected':'')+'>'+v+'</option>').join('')+'</select></label>'+
  '<label>Roof snow (psf)<select data-load="snowPsf"><option value="">Default (30)</option>'+[30,40,50,60,80,100].map(v=>'<option'+(loads.snowPsf===v?' selected':'')+'>'+v+'</option>').join('')+'</select></label></div></section>';
 h+='<section class="builder-section"><h3>Joints & cutting</h3><div class="field-grid">'+'<label>Panel edge joint<select data-shellset="joint">'+Object.entries({butt:'Butt',half_lap:'Half lap',recessed_spline:'Recessed spline'}).map(([v,t])=>'<option value="'+v+'"'+(s.joint===v?' selected':'')+'>'+t+'</option>').join('')+'</select></label>'+
  '<label>Saw blade (in)<input data-shellnum="kerf" value="'+esc(s.kerf)+'"></label><label>Spline gap (in)<input data-shellnum="splinePanelGap" value="'+esc(s.splinePanelGap)+'"></label><label>Plywood (in)<input data-shellnum="splineThickness" value="'+esc(s.splineThickness??'')+'" placeholder="unknown"></label></div></section>';
 h+='<section class="builder-section"><h3>Limits for ideas</h3><div class="field-stack"><label>Footprint must stay at least (ft²)<input data-req="minAreaFt2" type="number" min="0" step="any" value="'+esc(r.minAreaFt2)+'"></label>'+['lockFootprint','lockLength','lockWidth'].map(k=>'<label class="check"><input type="checkbox" data-req="'+k+'"'+(r[k]?' checked':'')+'>'+({lockFootprint:'Never suggest a different footprint',lockLength:'Keep the length',lockWidth:'Keep the width'}[k])+'</label>').join('')+'</div></section>';
 return h;
}
// The part of a compound roof the Roof step is shaping; the canvas outlines it and picks parts by click.
let roofWing='main';
function pickRoofWing(id){roofWing=id;renderHouse();}
function renderHouse(){
 if(!session)return;
 const wings=roofWingLayout(project().shell);if(wings&&!wings.segments.some(s=>s.id===roofWing))roofWing='main';
 canvas?.setRoofWing?.(category==='roof'&&wings?roofWing:null);
 patchHTML($('stepRail'),[...categories,...(builderView?[buildStep]:[])].map(([k,label,icon])=>'<button type="button" data-category="'+k+'" aria-pressed="'+(category===k)+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+icon+'</svg><span>'+label+'</span></button>').join(''));
 patchHTML($('houseBody'),'<div class="category-body'+(category==='build'?' build-body':'')+'">'+categoryHTML()+'</div>');
 if(category==='build')renderBuilderPanel();
}
function setCategory(next){
 if(comparison)cancelComparison();
 category=next;
 if(next==='rooms'){if(inspection!=='floor'){setInspection('floor');canvas.setPreset('top');}}
 else if(next!=='build'){if(!navTools.includes(tool))setTool('select');selection=null;canvas.setSelection(null);if(inspection!=='house'){setInspection('house');if(!homeView&&canvas.getState().preset==='top')canvas.setPreset('iso');}
  // The camera shows what this step changes: the porch from the front, the roof from a corner.
  if(Date.now()-lastCameraMove>4000){if(next==='porch')canvas.frameSide('front');else if(next==='roof'||next==='look')canvas.frameSide('gable');}}
 document.body.classList.toggle('rooms-mode',next==='rooms');
 renderHouse();renderInspector();refreshSpatial();renderRecommendation();scheduleViewport();
}
// Porch step: what is under a setback, an open porch or rooms with a balcony on top, and on a house of three or more
// floors which floor steps back (the floors below it keep this end).
function porchBelowCard(end,r,stories){
 const enclosed=Boolean(r.startFloor);
 let h='<p class="mini-label">Below it</p><div class="segmented card-switch" role="group" aria-label="Below the setback"><button data-set="below-'+end+':open" aria-pressed="'+!enclosed+'">Open porch</button><button data-set="below-'+end+':enclosed" aria-pressed="'+enclosed+'">Rooms, balcony above</button></div>';
 if(!enclosed)return h;
 // The balcony stays under the main roof between the side walls, or is open to the sky: then it is the floor's own
 // outline, an open top like any other (a deck or a low roof, its walls shaped on the plan).
 const sky=Boolean(r.outline),custom=!sky&&outlineSetbacks(project().shell).custom;
 h+='<p class="mini-label">Balcony</p><div class="segmented card-switch" role="group" aria-label="Over the balcony"><button data-set="sky-'+end+':roofed" aria-pressed="'+!sky+'">Under the roof</button><button data-set="sky-'+end+':open" aria-pressed="'+sky+'"'+(custom?' disabled title="An upper floor has its own outline; use Match floor 1 in the Floors step first"':'')+'>Open to the sky</button></div>';
 if(stories>2)h+='<p class="mini-label">Steps back on</p><div class="tiles four">'+s_range(2,stories).map(n=>tile('data-set="stepback-'+end+':'+n+'"','Floor '+n,r.startFloor===n,balconyIcon(n,stories))).join('')+'</div>';
 const below=r.startFloor===2?'The ground floor keeps':'Floors 1–'+(r.startFloor-1)+' keep';
 return h+'<p class="note">'+below+' this end; floor '+r.startFloor+' steps back and its balcony sits on top of the rooms below'+(sky?', open to the sky: shape it on the plan, or make it a roof in the Floors step.':'.')+'</p>';
}
const s_range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i);
// Floor outlines. On an upper floor's plan, dragging an outside wall shapes that floor alone: smaller than the floor
// below leaves an open top (a balcony, or a low roof if the owner picks Roof on its card), bigger overhangs it, and the
// app puts beams and posts under the walls that need them. Match floor 1 puts a floor back.
const WALL_IN={TL300S:4.125,TL500S:6.875,TL700S:9.625};
function floorOutlinesHTML(){
 const s=project().shell;if(s.storyHeights.length<2)return '';
 return '<h3>Floor outlines</h3><p class="note">On the plan, drag an outside wall of floor 2 or above in or out to make that floor smaller or bigger than the floor below.</p>'+
  (s.floorOutlines??[]).map(f=>'<div class="button-row"><span class="mini-label">Floor '+f.level+' has its own outline</span><button type="button" data-floor-match="'+f.level+'">Match floor 1</button></div>').join('')+
  openTops(s,{wallThickness:WALL_IN[s.wallPly]??4.125}).map(a=>'<p class="mini-label">Open top of floor '+a.level+' · '+Math.round(a.areaIn2/144)+' ft²</p>'+openTopSwitch(a)+
   (a.pitch!==null?slider('lowroof:'+a.id+':pitch','Steepness',a.pitch,{min:1,max:6,step:.5,fmt:pitchText,limits:['Gentle','Steeper']}):'')+openTopNote(a)).join('');
}
// An open top is a balcony, a flat roof or a sloped roof (a shed falling away from the floor above); a slope needs the
// open top to lie along one wall of the floor above.
function openTopSwitch(a){
 const use=a.use==='balcony'?'balcony':a.pitch!==null?'sloped':'roof',b=(v,label,extra='')=>'<button data-open-top="'+esc(a.id)+':'+v+'" aria-pressed="'+(use===v)+'"'+extra+'>'+label+'</button>';
 return '<div class="segmented card-switch" role="group" aria-label="Open top of floor '+a.level+'">'+b('balcony','Balcony')+b('roof','Flat roof')+
  b('sloped','Sloped roof',a.slopeable?'':' disabled title="A sloped roof needs the open top along one wall of the floor above"')+'</div>';
}
function openTopNote(a){
 if(a.use==='balcony')return '<p class="note">Floor '+(a.level+1)+' opens onto it; it has a railing along its open edges.</p>';
 if(a.pitch===null)return '<p class="note">A flat roof over floor '+a.level+(a.slopeable?'.':'; a sloped one needs the open top along one wall of floor '+(a.level+1)+'.')+'</p>';
 return '<p class="note">Falls away from floor '+(a.level+1)+'’s wall, '+dim(a.slope.riseIn)+' higher there than at the edge; floor '+a.level+'’s walls rise to meet it.</p>';
}
function reshapeWith(shell,label){
 const r=changeShell(project(),shell);lastReshape={trimmed:r.trimmed,removed:r.removed,lostOpenings:r.lostOpenings};changedKeys=['floorOutlines'];
 edited(()=>session.replace(r.project,{allowAutomatic:true}),{auto:true,label});const note=reshapeNote();if(note)toast(label+' · '+note);
}
function floorOutlineDrag(c){reshapeWith(footprintAPI.pushFloorOutlineWall(withoutAutoSupports(project().shell),c.level,c.id,c.offsetIn),'Floor '+c.level+' outline');}
function matchFloor(level){reshapeWith(footprintAPI.matchGroundOutline(withoutAutoSupports(project().shell),level),'Floor '+level+' → match floor 1');}
function openTopCard(piece,close,details){
 const id=piece.exposedAreaId,s=project().shell,a=openTops(s,{wallThickness:WALL_IN[s.wallPly]??4.125}).find(x=>x.id===id);
 const below=Number(/^open-floor-(\d+)/.exec(id)?.[1]??1),roof=a?a.use==='roof':piece.exposedUse==='roof';
 return '<header><strong>'+(roof?'Low roof':'Balcony')+'</strong><small>on top of floor '+below+'</small>'+close+'</header>'+
  (a?openTopSwitch(a)+openTopNote(a).replace('class="note"','class="menu-note"'):'')+(builderView?'<div class="menu-actions"><span class="push"></span>'+details+'</div>':'');
}
function setOpenTop(spec){
 const at=spec.lastIndexOf(':'),id=spec.slice(0,at),use=spec.slice(at+1),s=project().shell,shell=setExposedUse(s,id,use,{wallThickness:WALL_IN[s.wallPly]??4.125});if(shell===s)return;
 changedKeys=['floorOutlines'];edited(()=>session.replace(applyBuilderCommand(project(),{type:'setShell',shell}),{allowAutomatic:true}),{auto:true,label:'Open top → '+({roof:'Flat roof',sloped:'Sloped roof'}[use]??'Balcony')});
}
// Turn a design patch into a full shell, keeping every other value.
function tilePatch(spec){
 if(spec.startsWith('wing:')){const i=spec.lastIndexOf(':'),v=spec.slice(i+1);return {[spec.slice(0,i)]:v==='true'?true:v==='false'?false:v};}
 const [key,value]=spec.split(':'),s=project().shell;
 if(key==='stories'){const n=Number(value);return {storyHeights:Array.from({length:n},(_,i)=>s.storyHeights[i]??s.storyHeights.at(-1))};}
 if(key==='roof')return value==='flat'?{roof:'flat',pitch:0}:{roof:value,pitch:s.pitch||6};
 if(key==='ridge')return {ridge:value};
 // A balcony open to the sky (floor outlines) keeps its own kind through the porch tiles; Open porch and Under the roof
 // turn it back into a setback (shell.recess), and Open to the sky turns a balcony under the roof into floor outlines.
 const end0=/^(?:porch|below|stepback|sky)-(front|back)$/.exec(key)?.[1],cur=end0?porchSpec(s,end0):null;
 if(cur?.outline){
  const sky={depth:cur.depth,segment:cur.segment,startFloor:cur.startFloor};
  if(key.startsWith('porch-'))return {['outlineSetback-'+end0]:value==='none'?null:{...sky,segment:value==='part'?(cur.segment??{start:0,width:Math.round(endLength(s)/2)}):null}};
  if(key.startsWith('stepback-'))return {['outlineSetback-'+end0]:{...sky,startFloor:Number(value)}};
  if(key.startsWith('below-')&&value==='enclosed'||key.startsWith('sky-')&&value==='open')return {};
  const recess=copy(s.recess);recess[end0]={depth:cur.depth,segment:cur.segment?{...cur.segment}:null,balconyFloor:value==='open'?null:cur.startFloor,accessRequired:true,...(value==='open'?{}:{startFloor:cur.startFloor})};
  return {['outlineSetback-'+end0]:null,recess};
 }
 if(key.startsWith('sky-')){const recess=copy(s.recess),r=recess[end0];if(!r?.startFloor)throw Error('Choose rooms below the porch first');if(value!=='open')return {};
  recess[end0]=null;return {recess,['outlineSetback-'+end0]:{depth:r.depth,segment:r.segment?{...r.segment}:null,startFloor:r.startFloor}};}
 const porch=/^porch-(front|back)$/.exec(key);
 if(porch){const end=porch[1],r=s.recess[end],recess={...copy(s.recess)};recess[end]=value==='none'?null:{depth:r?.depth??72,segment:value==='part'?(r?.segment??{start:0,width:Math.round(endLength(s)/2)}):null,balconyFloor:r?.balconyFloor??null,accessRequired:r?.accessRequired??true,...(r?.startFloor?{startFloor:r.startFloor}:{})};return {recess};}
 // What is under the setback: an open porch through every floor, or the ground floor's rooms with a balcony on top.
 const below=/^below-(front|back)$/.exec(key);
 if(below){const end=below[1],recess=copy(s.recess),r=recess[end];if(!r)throw Error('Choose a porch first');
  // Rooms below with a balcony above starts open to the sky (user direction, 2026-10-09): the floors from floor 2 up are
  // the floor's own outline, an open top the owner can drag or make a roof; "Under the roof" is one click away.
  if(value==='enclosed'){recess[end]=null;return {recess,['outlineSetback-'+end]:{depth:r.depth,segment:r.segment?{...r.segment}:null,startFloor:2}};}
  delete r.startFloor;return {recess};}
 // Which floor a setback over rooms starts on; its balcony is on that floor.
 const stepback=/^stepback-(front|back)$/.exec(key);
 if(stepback){const end=stepback[1],recess=copy(s.recess),r=recess[end];if(!r?.startFloor)throw Error('Choose rooms below the porch first');r.startFloor=r.balconyFloor=Number(value);return {recess};}
 const balcony=/^balcony-(front|back)$/.exec(key);
 if(balcony){const end=balcony[1],recess=copy(s.recess);if(recess[end])recess[end].balconyFloor=Number(value)||null;return {recess};}
 throw Error('Unknown choice '+spec);
}
// Size changes resize the whole house: rooms, open areas and columns follow the envelope.
// Size, porch and roof changes reshape the whole house: rooms, open areas and doors follow, and
// anything that no longer fits is trimmed to the new outline rather than blocking the change.
let lastReshape={trimmed:[],removed:[],lostOpenings:null};
function sizedProject(patch,base=project()){
 const r=applySliderPatch(base,patch);lastReshape={roofWingNotes:r.roofWingNotes??[],trimmed:r.trimmed,removed:r.removed,lostOpenings:r.lostOpenings};return r.project;
}
// "2 windows and a door", for openings that were on a wall the change took away.
function openingsWords(lost){if(!lost)return '';const n=(k,one,many)=>lost[k]?(lost[k]===1?'a '+one:lost[k]+' '+many):'';const list=[n('window','window','windows'),n('door','door','doors'),n('garage_door','garage door','garage doors')].filter(Boolean);return list.length>1?list.slice(0,-1).join(', ')+' and '+list.at(-1):list[0]??'';}
function reshapeNote(){const {trimmed,removed,lostOpenings}=lastReshape;const parts=[];if(lastReshape.roofWingNotes?.length)parts.push(roofWingNote(lastReshape.roofWingNotes,{pitchText,dim}));if(trimmed.length)parts.push(trimmed.join(', ')+(trimmed.length===1?' got':' got')+' smaller to fit');if(removed.length)parts.push(removed.join(', ')+' no longer fit'+(removed.length===1?'s':'')+' and '+(removed.length===1?'was':'were')+' removed');
 const lost=openingsWords(lostOpenings),count=lostOpenings?Object.values(lostOpenings).reduce((a,b)=>a+b,0):0;if(lost)parts.push(lost.replace(/^a /,'A ').replace(/^./,c=>c.toUpperCase())+' on a wall that was taken away '+(count===1?'was':'were')+' removed');return parts.join('; ');}
function applyShape(kind){
 const r=fitShape(project(),kind);lastReshape={trimmed:r.trimmed,removed:r.removed,lostOpenings:r.lostOpenings};
 changedKeys=['shape'];edited(()=>session.replace(r.project,{allowAutomatic:true}),{auto:true,label:'Outline → '+({rectangle:'Box',l:'L-shape',stepped:'Stepped'}[kind])});maybeFit();
 const note=reshapeNote();if(note)toast(({rectangle:'Box',l:'L-shape',stepped:'Stepped'}[kind])+' outline · '+note);
}
// Removing floors takes their rooms with them, after one confirmation.
// Removing floors takes their rooms with them; Undo brings everything back.
function setStories(n){
 // Rooms come from walls, so removing a floor's walls, open areas and columns empties it.
 const p=project(),extra=p.architecture.floors.filter(f=>f.level>n),rooms=extra.reduce((k,f)=>k+f.rooms.filter(r=>r.use||!/^Room \d+$/.test(r.name)).length,0);
 let next=p;
 for(const f of extra){for(const key of ['zones','columns'])for(const o of [...f[key]])next=applyBuilderCommand(next,{type:'remove',level:f.level,id:o.id});for(const w of f.walls.filter(w=>w.source!=='exterior'&&w.open!=='auto'))try{next=applyBuilderCommand(next,{type:'remove',level:f.level,id:w.id});}catch{}}
 // Floors that go away take their own outlines with them (the house is back to one outline when none is left).
 // A balcony open to the sky steps back on the new top floor at most, and becomes an open porch at one floor.
 let shell=withoutAutoSupports(next.shell);const sky=outlineSetbacksForStories(shell,n);
 if(sky)shell=sky;else{for(const l of (shell.floorOutlines??[]).map(f=>f.level).filter(l=>l>n).reverse())shell=footprintAPI.matchGroundOutline(shell,l);
  shell.storyHeights=Array.from({length:n},(_,i)=>shell.storyHeights[i]??shell.storyHeights.at(-1));}
 for(const end of ['front','back']){const r=shell.recess[end];if(!r)continue;
  // A balcony over rooms needs a floor above them: it moves down to the new top floor, and with one floor left the
  // setback goes back to an open porch.
  if(r.startFloor>n){if(n>1)r.startFloor=r.balconyFloor=n;else{delete r.startFloor;r.balconyFloor=null;}}else if(r.balconyFloor>n)r.balconyFloor=null;}
 const reshaped=Boolean(sky)||(next.shell.floorOutlines??[]).length!==(shell.floorOutlines??[]).length;
 next=reshaped?changeShell(next,shell).project:applyBuilderCommand(next,{type:'setShell',shell});const before=next;next=addMissingStairs(next);const stairAdded=next!==before;changedKeys=['storyHeights'];if(level>n)level=n;edited(()=>session.replace(next,{allowAutomatic:true}),{auto:true,label:n+(n===1?' floor':' floors')});maybeFit();
 if(stairAdded)toast('Added a stair up to floor '+n+'. Select it to turn or move it.');
 else if(extra.length&&(rooms||extra.some(f=>f.walls.some(w=>w.source!=='exterior'))))toast('Removed floor'+(extra.length>1?'s ':' ')+extra.map(f=>f.level).join(' and ')+(rooms?' and its '+rooms+' room'+(rooms===1?'':'s'):'')+'.');
}
// The camera follows the house after a change, unless the person moved it in the last few seconds.
function maybeFit(){if(Date.now()-lastCameraMove>10000)requestAnimationFrame(()=>canvas?.fit());}
// History labels for design changes, in the words the panels use.
function describePatch(patch){
 const k=Object.keys(patch),v=patch[k[0]];
 if(k.includes('length')&&k.includes('width'))return 'Size → '+dim(patch.length)+' × '+dim(patch.width);
 const wing=roofWingWords(project().shell,k[0],v,{pitchText,dim});if(wing)return wing;
 if(k[0].startsWith('lowroof:'))return 'Low roof steepness → '+pitchText(v);
 const words={length:'Length',width:'Width',pitch:'Steepness',eaveOverhang:'Eaves',rakeOverhang:'Gable ends'};
 if(words[k[0]])return words[k[0]]+' → '+(k[0]==='pitch'?pitchText(v):dim(v));
 if(k[0]==='roof')return 'Roof → '+v[0].toUpperCase()+v.slice(1);
 if(k[0]==='ridge')return 'Ridge → '+(v==='length'?'along the house':'across the house');
 if(k[0]==='recess')return 'Changed the porch';
 if(/^height\d+$/.test(k[0]))return 'Floor '+(Number(k[0].slice(6))+1)+' ceiling → '+dim(v);
 if(/^recess/.test(k[0]))return 'Changed the porch';
 if(k.some(x=>x.startsWith('outlineSetback-')))return 'Changed the balcony';
 return 'Changed the house';
}
function commitDesign(patch){
 changedKeys=Object.keys(patch);
 const next=sizedProject(patch);editLabel=describePatch(patch);edited(()=>session.replace(next,{allowAutomatic:true}),{auto:true});movedKeys=Object.keys(patch);
 if(['length','width','storyHeights','roof','ridge'].some(k=>k in patch)||Object.keys(patch).some(k=>/^(height|recess|outlineSetback)/.test(k)))maybeFit();
 const note=reshapeNote();if(note)toast(note[0].toUpperCase()+note.slice(1));
}
// Live preview while a slider moves: rebuild with the current construction; commit on release.
// Live preview while a slider moves or a tile is hovered: the house is rebuilt in a worker, at most one request in
// flight, newest value next; the canvas only redraws. The committed change is built in full on release.
let previewWorker=null,previewWorkerFailed=false,previewInFlight=false,previewEpoch=0;
function previewDesign(patch){
 previewPending=patch;
 if(previewWorkerFailed||typeof Worker!=='function'){if(!previewFrame)previewFrame=requestAnimationFrame(()=>{previewFrame=0;const next=previewPending;previewPending=null;if(next)previewHere(next);});return;}
 if(!previewInFlight)sendPreview();
}
function sendPreview(){
 const patch=previewPending;previewPending=null;if(!patch)return;
 if(!previewWorker){
  try{
   previewWorker=new Worker(new URL('./builder-preview-worker.mjs',import.meta.url),{type:'module'});
   previewWorker.onmessage=({data})=>{if(data.type==='preview')receivePreview(data);};
   previewWorker.onerror=()=>{previewWorkerFailed=true;previewInFlight=false;previewWorker?.terminate();previewWorker=null;if(patch&&preview!==null)previewHere(patch);};
   previewWorker.postMessage({type:'init',catalog,joints});
  }catch{previewWorkerFailed=true;previewHere(patch);return;}
 }
 previewInFlight=true;
 previewWorker.postMessage({type:'preview',epoch:previewEpoch,base:project(),patch,seamModes:[current().built.model.mode].filter(Boolean)});
}
function receivePreview(data){
 previewInFlight=false;
 // An answer for a preview that has ended (released, restored or replaced by an edit) is dropped.
 if(data.epoch===previewEpoch){
  if(data.error)showPreviewError(data.patch,data.error);
  else showPreview(data.patch,data.project,data.shown,data.built);
 }
 if(previewPending)sendPreview();
}
function showPreview(patch,shownProject,supportProject,built){
 preview={patch,project:supportProject,built};canvas.setProject(shownProject,built);
 const c=canvas.getState?.();if(!c||c.level!==level||c.lowerContext!==$('lowerContext').checked)canvas.setFloor(level,{lowerContext:$('lowerContext').checked});
 $('previewStatus').hidden=true;renderResults();
}
function showPreviewError(patch,message){preview={patch,error:humanFailure(message)};$('previewStatus').hidden=false;$('previewStatus').classList.add('invalid');$('previewStatus').textContent=preview.error;renderResults();}
// Fallback when workers are unavailable: the same preview on this thread.
function previewHere(next){
 try{const p=sizedProject(next),{project:shown,built:b}=withLastSupports(p);showPreview(next,p,shown,b);}
 catch(e){showPreviewError(next,e.message);}
}
// While a slider or tile previews, the posts and beams the app last placed stay where they were, so
// structure never blinks out mid-drag; the background solve moves them once the change is made.
// A preview holds the seam layout the house has now, so seams do not jump mid-drag, and reuses the solids of pieces
// that only moved (see buildBuilderProject); the committed change is built in full.
function withLastSupports(p){
 const q=withSupportsFrom(project(),p),options={seamModes:[current().built.model.mode].filter(Boolean),preview:true};
 if(q!==p)try{return {project:q,built:buildBuilderProject(q,catalog,joints,options)};}catch{}
 return {project:p,built:buildBuilderProject(p,catalog,joints,options)};
}
function endPreview(){preview=null;previewEpoch++;previewPending=null;if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}$('previewStatus').hidden=true;$('previewStatus').classList.remove('invalid');}
// Design notices: plain facts from the plan (a room with no way in, stairs arriving in a bathroom).
// They show as badges on the plan, in the selected object's card and in the pill above the tools.
function notices(){
 const p=project(),key=builderSignature(p);if(noticeCache?.key===key)return noticeCache.list;
 let list=[];try{list=designIssues(p);}catch{}
 noticeCache={key,list};return list;
}
const noticesFor=id=>notices().filter(n=>n.objectIds.length<=3&&n.objectIds.includes(id));
function renderNotices(){
 if(!session)return;const list=preview||comparison?[]:notices(),pill=$('noticePill');
 canvas.setNotices(list);pill.hidden=!list.length;if(!list.length){noticesOpen=false;$('noticeList').hidden=true;return;}
 $('noticeButton').innerHTML=issueIcon+'<span>'+(list.length===1?esc(list[0].title):list.length+' things to look at')+'</span>';$('noticeButton').setAttribute('aria-expanded',String(noticesOpen));
 const access=list.filter(n=>n.id.startsWith('issue:access:'));let all='';
 if(access.length>1){const {commands}=accessDoors(project());if(commands.length)all='<div class="notice-all"><span>'+access.length+' rooms have no way in</span><button class="primary" data-notice-fix="all-doors">Add '+commands.length+' doors</button></div>';}
 patchHTML($('noticeList'),'<header><strong>Things to look at</strong><small>They never stop you designing.</small></header>'+all+list.map(n=>'<div class="notice-row">'+issueIcon+'<div><strong>'+esc(n.title)+'</strong>'+(n.detail?'<small>'+esc(n.detail)+'</small>':'')+'</div><button class="text-button" data-notice-show="'+esc(n.id)+'">Show</button>'+(n.fix?'<button data-notice-fix="'+esc(n.id)+'">'+esc(n.fix.label)+'</button>':'')+'</div>').join(''));
 $('noticeList').hidden=!noticesOpen;
}
function showNotice(n){
 noticesOpen=false;$('noticeList').hidden=true;$('designPackage').hidden=true;
 const id=n.objectIds[0],kind=n.objectIds.length>1?'room':locateObject(id)?.kind??'stair';
 if(category!=='rooms')setCategory('rooms');chooseLevel(String(n.level));selectObject({kind,id,level:n.level},{focus:true});canvas.setEmphasis(n.objectIds);setTimeout(()=>{if(!hold)canvas?.setEmphasis([]);},2600);
}
function fixNotice(id){
 const inPackage=!$('designPackage').hidden;applyFix(id);if(inPackage)openPackage({keepReceipt:true});
}
function applyFix(id){
 if(id==='all-doors'){const {commands}=accessDoors(project());if(!commands.length)return;editLabel='Added '+commands.length+' doors';command(commands.length===1?commands[0]:{type:'batch',commands});toast('Added '+commands.length+' doors so every room has a way in');noticesOpen=false;renderNotices();return;}
 const n=notices().find(x=>x.id===id);if(!n?.fix)return;editLabel=n.fix.label.replace(/^Add /,'Added ')+' · '+n.title.replace(/ has no way in$/,'');command(n.fix.command);toast(n.fix.label.replace(/^Add /,'Added ')+' · '+n.title.replace(/ has no way in$/,' can be reached now'));renderNotices();
}
function findings(){return [...new Map([...(current().built.findings??[]),...(analysis?.findings??[])].map(f=>[f.id,f])).values()];}
// Only problems the person can act on are marked on the model; construction notes stay in the panel.
function displayedFindings(){return (comparison&&comparisonView==='candidate'?(comparison.built.candidate.findings??[]):findings()).filter(f=>f.severity==='required');}
function renderReviewCount(){renderResults();}
function availableProposals(){return (analysis?.proposals??[]).filter(p=>p.descriptor?.kind==='dimensions'&&p.deltas?.stockCount<0);}
function stockFitIssue(){const count=current().built.model.bad?.length??0;return count?num(count,0)+' panel'+(count===1?' does':'s do')+' not fit available stock':'';}
function chooseLiveProposal(){
 if(!analysis||analysis.signature!==builderSignature(project())||selection||category==='rooms')return null;
 // Construction is automatic; the only ideas offered are optional size changes that save panels.
 return attention.visible().filter(p=>isBuilderProposalCurrent(project(),p)&&p.descriptor?.kind==='dimensions'&&p.deltas?.stockCount<0&&p.deltas.unassignedCount<=0).sort((a,b)=>a.deltas.stockCount-b.deltas.stockCount)[0]??null;
}
function ensureFocusedAnalysis(){
 if(analysisBusy||!selection||!['wall','exterior'].includes(selection.kind)||!analysis)return;
 const key=builderSignature(project())+':'+selection.id;if(requestedContextKey===key||analysis.proposals.some(p=>p.descriptor?.kind==='boundary'&&p.descriptor.wallIds?.includes(selection.id)))return;
 requestedContextKey=key;const captured=pendingCorrection,state=current(),eligible=captured&&captured.revision===state.revision&&captured.signature===builderSignature(state.project);if(!eligible)pendingCorrection=null;scheduleAnalysis({auto:Boolean(eligible)});
}
function refreshSpatial(){
 if(!canvas||!session)return;
 liveProposal=builderView?chooseLiveProposal():null;if(concernIds.length&&liveProposal&&!/^(Panels adjusted|Fix applied|Done:)/.test(activity))activity='';
 // Only a local wall suggestion is ghosted in place; whole-house changes appear when the builder asks to preview them.
 const p=liveProposal?.descriptor?.kind==='boundary'?liveProposal:null,key=p?analysis.signature+':'+p.id:'';
 if(key!==suggestionKey){suggestionKey=key;suggestion=null;if(p)try{suggestion=compareBuilderProjects(project(),p.project,catalog,joints);}catch(e){analysisError='Preview unavailable: '+e.message;}}
 // Homeowners never see construction flags on the model; the app resolves them in the background.
 canvas.setFindings(builderView?displayedFindings():[],{affectedIds:builderView?liveProposal?.affectedIds??liveProposal?.changedIds??[]:[]});canvas.setSuggestion(suggestion?.candidate??null,{changedIds:p?.descriptor?.kind==='boundary'?p.descriptor.wallIds:suggestion?.changedIds??[]});
 $('spatialLegend').hidden=true;
}
function showConcern({objectId,findingIds,selection:next}){
 concernIds=[objectId];focusedIds=[objectId];if(next){selection=next;level=canvas.getState().level;renderLevelTabs();updateViewLabel();}
 refreshSpatial();renderInspector();renderRecommendation();ensureFocusedAnalysis();
 if(!liveProposal){const f=findings().find(f=>findingIds.includes(f.id));activity=f?.presentation?.summary??f?.title??'Local concern requires design';renderRecommendation();}
}
function saveAttention(){try{store.saveAttention(attention.exportState());}catch(e){error(e,'Recommendation preferences could not be saved');}}
function scheduleAttentionWake(){clearTimeout(attentionTimer);const next=attention.nextWakeAt();if(next!==null)attentionTimer=setTimeout(()=>{refreshSpatial();renderRecommendation();if(drawer==='review')renderDrawer();},Math.max(1,Math.min(2147483647,next-Date.now()+10)));}
const uniqueText=items=>[...new Set((items??[]).map(t=>plain(typeof t==='string'?t:JSON.stringify(t))).filter(Boolean))];
function roomOutlineText(p){
 const before=project().architecture.floors.flatMap(f=>f.rooms),after=p.project.architecture.floors.flatMap(f=>f.rooms),changed=before.filter(r=>JSON.stringify(r.polygon)!==JSON.stringify(after.find(o=>o.id===r.id)?.polygon)).length;
 return changed?changed+' room '+(changed===1?'outline changes':'outlines change'):'Room outlines unchanged';
}
function proposalDescription(p){
 const d=p.deltas,parts=[];
 if(d){
  if(d.stockCount===null)parts.push('Complete CLT purchasing benefit unavailable');else parts.push(d.stockCount===0?'Stock panels unchanged':num(d.before.stockCount,0)+' → '+num(d.after.stockCount,0)+' stock panels');
  if(d.maxFloorPanelCutLengthIn===0)parts.push('Longest floor blank unchanged');else if(Number.isFinite(d.maxFloorPanelCutLengthIn))parts.push('Longest floor blank '+dim(d.before.maxFloorPanelCutLengthIn)+' → '+dim(d.after.maxFloorPanelCutLengthIn));
 }
 let html='<p data-proposal-reason>'+esc(plain(p.reason))+'</p>';
 if(parts.length)html+='<p class="proposal-measure"><strong>Measured result:</strong> '+parts.map(esc).join(' · ')+'.</p>';
 if(d)html+='<p class="proposal-measure"><strong>Room / member tradeoff:</strong> '+(roomOutlineText(p)+(d.roomAreaFt2?' · '+(d.roomAreaFt2>0?'+':'')+num(d.roomAreaFt2)+' ft² gross area':''))+'; '+num(d.before.beamCount,0)+' → '+num(d.after.beamCount,0)+' beams, '+num(d.before.postCount,0)+' → '+num(d.after.postCount,0)+' posts.</p>';
 return html;
}
function compactProposalDescription(p){
 const reason=plain(p.reason).split(/(?<=[.!?])\s+/)[0],short=reason.length>150?reason.slice(0,147).replace(/\s+\S*$/,'')+'…':reason,d=p.deltas;
 let benefit='Measured benefit unavailable.';
 if(d){if(d.stockCount===null)benefit='Complete CLT purchase benefit unavailable.';else if(d.stockCount!==0)benefit='Stock panels: '+num(d.before.stockCount,0)+' → '+num(d.after.stockCount,0)+'.';else if(Number.isFinite(d.maxFloorPanelCutLengthIn)&&d.maxFloorPanelCutLengthIn!==0)benefit='Longest floor blank: '+dim(d.before.maxFloorPanelCutLengthIn)+' → '+dim(d.after.maxFloorPanelCutLengthIn)+'.';else benefit='No stock or floor-length benefit measured.';}
 return '<p class="recommendation-short-reason">'+esc(short)+'</p><p class="recommendation-short-measure">'+esc(benefit)+'</p><p class="metrics-note">Engineering review needed · full tradeoffs in Compare.</p>';
}
function deltaHTML(d){
 const rows=[['footprintAreaFt2','Footprint (ft²)',1],['roomAreaFt2','Gross room area (ft²)',1],['panelCount','CLT pieces',0],['stockCount','Stock panels',0],['cutCount','Stock cuts',0],['cutLengthIn','Blank lengths (in)',2],['framedAreaFt2','Framing area (ft²)',1],['beamCount','Beams',0],['postCount','Posts',0],['supportMemberVolumeIn3','Timber (in³)',0]];
 return '<table class="delta-table"><thead><tr><th>Quantity</th><th>Original</th><th>Alternative</th><th>Change</th></tr></thead><tbody>'+rows.map(([k,label,digits])=>'<tr><th>'+label+'</th><td>'+num(d.before[k],digits)+'</td><td>'+num(d.after[k],digits)+'</td><td>'+(d[k]===null?'—':(d[k]>0?'+':'')+num(d[k],digits))+'</td></tr>').join('')+'</tbody></table>';
}
function proposalEvidence(p){return proposalDescription(p)+uniqueText(p.tradeoffs).map(t=>'<p class="field-help">'+esc(t)+'</p>').join('')+'<details data-proposal-evidence><summary>Technical evidence & sources</summary>'+uniqueText(p.evidence).map(t=>'<p class="field-help">'+esc(t)+'</p>').join('')+'<pre class="provenance">'+esc(plain(JSON.stringify(p.provenance,null,2)))+'</pre></details><details><summary>Quantity basis</summary><p class="field-help">Room area measures gross room polygons. Clear usable room area is not evaluated.</p></details>';
}
// Plain titles for suggestions; the assistant's own wording stays in the summary and details.
function proposalTitle(p){
 const d=p.descriptor;
 if(d?.kind==='dimensions')return p.deltas?.stockCount<0?'Trim the footprint, save '+num(-p.deltas.stockCount,0)+' panel'+(p.deltas.stockCount===-1?'':'s'):d.targetShell?'Resize to '+formatArchitectural(d.targetShell.length)+' × '+formatArchitectural(d.targetShell.width):'Adjust the footprint';
 if(d?.kind==='boundary')return ({clt:'Make this wall CLT',beam_posts:'Use a beam and posts here',beam_clt:'Use a beam with CLT ends here',framed:'Make this a stud wall'}[d.construction]??(p.presentation?.title??plain(p.title)));
 return p.presentation?.title??plain(p.title);
}
function proposalSummary(p){
 const text=p.presentation?.summary?.replace('less modeled framing','less framed wall area')??plain(p.reason).split(/(?<=[.!?])\s+/)[0];
 return p.descriptor?.kind==='dimensions'?text.split(':')[0]:text;
}
function proposalHTML(p){
 return '<details class="review-item"><summary>'+esc(proposalTitle(p))+(p.presentation?.location?' <small>· '+esc(p.presentation.location)+'</small>':'')+'</summary><div class="live-deltas">'+compactDeltas(p)+'</div><p>'+esc(proposalSummary(p))+'</p><div class="button-row"><button data-compare="'+esc(p.id)+'">Preview</button></div><details><summary>Reason & tradeoffs</summary>'+proposalEvidence(p)+'</details></details>';
}
function stockOrder(built=current().built){
 const groups=new Map();
 for(const st of built.model.stocks??[]){const g=groups.get(st.sku)??{sku:st.sku,layup:st.layup,width:st.width,length:st.length,count:0};g.count++;groups.set(st.sku,g);}
 return [...groups.values()].sort((a,b)=>a.layup.localeCompare(b.layup)||a.length-b.length);
}
const decisionIcons={walls:'<path d="M4 20V6h16v14M4 13h16M12 6v14"/>',floor:'<path d="M3 15h18M5 15l3-6h8l3 6"/>',roof:'<path d="M3 13 12 5l9 8"/>',support:'<path d="M4 7h16M7 7v13M17 7v13"/>'};
function currentSolve(){return solveResult&&solveResult.signature===builderSignature(project())?solveResult:null;}
// The right panel answers one question first — can this be built? — then shows how and what to order.
// The homeowner sees their own numbers; construction appears only in builder view.
function houseFacts(p=project()){
 const s=p.shell,perFloor=floorAreaFt2(s,1),floors=s.storyHeights.length,rooms=p.architecture.floors.flatMap(f=>f.rooms),openings=p.architecture.floors.flatMap(f=>f.openings??[]);
 const count=use=>rooms.filter(r=>r.use===use).length;
 return {perFloor,total:totalAreaFt2(s),floors,rooms:rooms.length,bedrooms:count('bedroom'),baths:count('bath'),doors:openings.filter(o=>o.kind!=='window').length,windows:openings.filter(o=>o.kind==='window').length};
}
// data-solving lets tests (and assistive tech hints) know when the background construction search is running.
function renderResults(){if(!session)return;document.body.dataset.solving=String(Boolean(solveBusy));renderSummary();renderBuilderPanel();renderNotices();if(category==='rooms')renderHouse();}
function renderSummary(){
 const el=$('summaryCard'),p=preview?.project??project(),f=houseFacts(p),r=currentSolve();
 const asking=!preview&&!solveBusy&&!comparison&&((r&&!r.buildable)||solveFailed);
 el.classList.toggle('asking',Boolean(asking));
 el.classList.toggle('compact',false);
 if(asking){patchHTML(el,questionHTML(r));return;}
 // In the plan the summary shrinks to one line so the floor gets the room; it opens on click.
 if(inspection==='floor'&&!summaryOpen){el.classList.add('compact');patchHTML(el,'<button type="button" class="summary-compact" data-action="summary-toggle" title="Show the house summary"><strong>'+num(f.total,0)+'</strong> ft²'+(()=>{const pc=priceCompact();return (pc?'':(f.bedrooms?' · '+f.bedrooms+' bd':'')+(f.baths?' · '+f.baths+' ba':''))+pc;})()+'<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3"/></svg></button>');scheduleViewport();return;}
 patchHTML(el,'<div class="area"><strong>'+num(f.total,0)+'</strong><span>ft²'+(f.floors>1?' on '+f.floors+' floors':'')+'</span></div><dl>'+
  (f.bedrooms?'<dt>Bedrooms</dt><dd>'+f.bedrooms+'</dd>':'')+(f.baths?'<dt>Bathrooms</dt><dd>'+f.baths+'</dd>':'')+
  '<dt>Rooms</dt><dd>'+f.rooms+'</dd><dt>Doors · windows</dt><dd>'+f.doors+' · '+f.windows+'</dd>'+panelsStat()+'</dl><p class="footprint">'+dim(p.shell.length)+' × '+dim(p.shell.width)+(f.floors>1?' · '+num(f.perFloor,0)+' ft² a floor':'')+'</p>'+priceStat()+(inspection==='floor'?'<button type="button" class="text-button summary-less" data-action="summary-toggle">Show less</button>':''));
 scheduleViewport();
}
// Sterling panels the house needs. While a slider or tile previews, the change shows beside it, like a stat in a character customizer.
function panelCount(built){const q=built?.quantities?.clt;return q?.takeoffComplete&&Number.isInteger(q.stockCount)?q.stockCount:null;}
function panelsStat(){
 const now=panelCount(current().built);if(now===null)return '';
 const shown=preview?.built?panelCount(preview.built):now,d=shown===null?0:shown-now;
 return '<dt>Panels</dt><dd class="panels-stat">'+(shown??now)+(d?'<span class="stat-delta '+(d>0?'more':'less')+'">'+(d>0?'+':'−')+Math.abs(d)+'</span>':'')+'</dd>';
}
// The approximate cost, as one quiet line under the footprint; while a slider or tile previews, the change shows beside it like the panel count.
function priceStat(){
 if(!priceData)return '';
 const now=estimateBuilt(project(),current().built,priceData);if(!now)return '';
 const shown=preview?.built&&preview.project?estimateBuilt(preview.project,preview.built,priceData)??now:now;
 return priceLineHTML(shown,now)+priceBreakdownHTML(shown,now)+priceNoteHTML(shown,priceData);
}
// In the plan the card is one line; the estimate stays on it, and the breakdown opens with the card.
function priceCompact(){
 if(!priceData)return '';
 const now=estimateBuilt(project(),current().built,priceData);if(!now)return '';
 return priceCompactHTML(preview?.built&&preview.project?estimateBuilt(preview.project,preview.built,priceData)??now:now,now);
}
// The only construction message a homeowner ever sees: one question, in house terms, with picture choices.
function questionHTML(r){
 const undo='<div class="undo-row"><button type="button" class="text-button" data-action="toast-undo">Undo my last change</button></div>';
 if(!r||solveFailed)return '<div class="question"><h3>That change needs a different approach</h3><p>We couldn’t work out how to build it from Sterling panels.</p>'+undo+'</div>';
 const kinds=new Set((r.problems??[]).map(x=>x.kind)),roof=kinds.has('roof')||/roof/.test(r.unresolved??''),floor=kinds.has('floor')||/floor/.test(r.unresolved??''),tall=/tallest wall/.test(r.unresolved??'');
 const transfer=kinds.has('transfer'),beam=kinds.has('beam');
 const title=tall?'These walls are taller than Sterling makes':roof?'This roof needs a change to be built':floor?'This floor needs a change to be built':'This house needs a change to be built';
 const why=tall?'Make a floor a little lower, or pick a lower roof.':roof?'Its panels would be longer than any Sterling panel.':floor?'Its panels would have to reach further than Sterling panels can.':transfer?'Some posts would stand on an upper floor with nothing below them.':beam?'One of the beams would be too long to hold up without a post along the way.':'Some parts would not fit Sterling panels.';
 const s=project().shell,stories=s.storyHeights.length;
 const choice=(f,i)=>{
  const p=f.patch??{};let icon='',note='';
  if(p.roof){icon=roofTileIcons[p.roof]??'';note='Changes the roof shape';}
  else if(p.width!==undefined){icon=shapeIcons.rectangle;const d=s.width-p.width;note=(d>0?'−':'+')+dim(Math.abs(d))+' wide · '+(d>0?'−':'+')+num(Math.abs(d)*s.length/144*stories,0)+' ft²';}
  else if(p.length!==undefined){icon=shapeIcons.rectangle;const d=s.length-p.length;note=(d>0?'−':'+')+dim(Math.abs(d))+' long';}
  return '<button type="button" data-fix="'+i+'">'+icon+'<span><strong>'+esc(f.label)+'</strong>'+(note?'<small>'+esc(note)+'</small>':'')+'</span></button>';
 };
 return '<div class="question"><h3>'+esc(title)+'</h3><p>'+esc(why)+(r.fixes?.length?' Pick one:':'')+'</p>'+(r.fixes?.length?'<div class="choices">'+r.fixes.map(choice).join('')+'</div>':'')+undo+'</div>';
}
function updateSidePanel(){$('inspector').hidden=$('selectionCard').hidden;scheduleViewport();}
const overrideCount=()=>{const p=project();return Object.keys(p.construction?.locks??{}).length+p.architecture.floors.reduce((n,f)=>n+f.walls.filter(w=>w.locked&&w.source!=='exterior').length,0);};
// Builder view: everything the app decided, every override, the parts and what is not checked, as tabs of the Build step.
function renderBuilderPanel(){
 updateSidePanel();
 if(!builderView||category!=='build'||!$('buildBody'))return;
 const live=preview?.built,b=live??current().built,q=b.quantities,m=b.model,complete=q.clt.takeoffComplete,util=m.totals?.utilization,r=currentSolve();
 let h='';
 if(preview)h+='<section class="build-status"><span class="status-dot"></span><div><strong>Previewing</strong><p>Let go to apply.</p></div></section>';
 else if(solveBusy)h+='<section class="build-status working"><span class="status-dot"></span><div><strong>Working out the construction…</strong></div></section>';
 else if(r?.buildable)h+='<section class="build-status ok"><span class="status-dot"></span><div><strong>Fits Sterling panels</strong><p>Every span is inside Sterling’s published tables and every piece fits stock. Engineering review still needed.</p></div></section>';
 else if(r)h+='<section class="build-status blocked"><span class="status-dot"></span><div><strong>Needs a change</strong><p>'+esc(r.unresolved?('With this setup, '+r.unresolved+'.'):'Some parts don’t fit Sterling panels.')+'</p>'+(r.fixes?.length?'<div class="fixes">'+r.fixes.map((f,i)=>'<button type="button" data-fix="'+i+'">'+esc(f.label)+(Number.isFinite(f.panels)?' <small>'+f.panels+' panels</small>':'')+'</button>').join('')+'</div>':'')+'</div></section>';
 else if(pendingSolve)h+='<section class="build-status blocked soft"><span class="status-dot"></span><div><strong>Built as saved in this file</strong><p>The app would choose the construction differently.</p><div class="fixes"><button type="button" data-action="accept-solve">Let the app decide</button></div></div></section>';
 else if(solveError)h+='<section class="build-status blocked"><span class="status-dot"></span><div><strong>Construction search failed</strong><p>'+esc(solveError)+'</p></div></section>';
 h+='<div class="hero-number"><strong>'+num(complete?q.clt.stockCount:(m.stocks?.length??0),0)+'</strong><span>Sterling CLT panels'+(complete?'':' so far')+(complete&&Number.isFinite(util)?' · '+Math.round(util*100)+'% used':'')+'</span></div>';
 if(!preview&&r?.decisions?.length)h+='<section class="builder-section"><h3>How it’s built</h3>'+r.decisions.map(d=>'<div class="decision"'+(d.objectId?' data-locate-decision="'+esc(d.objectId)+'"':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+(decisionIcons[d.area]??decisionIcons.walls)+'</svg><div><strong>'+esc(d.title)+'</strong><span>'+esc(d.value)+'</span><small>'+esc(d.note)+'</small></div></div>').join('')+'</section>';
 const required=findings().filter(f=>f.scope!=='global'&&f.severity==='required'),global=findings().filter(f=>f.scope==='global'),ideas=availableProposals().filter(p=>p.id!==(comparison?.proposal??liveProposal)?.id);
 let d='';
 if(required.length)d+='<section class="builder-section" id="concerns"><h3>Flags <small>'+required.length+'</small></h3>'+required.map(f=>{const id=[...new Set(f.objectIds??[])].find(id=>locateObject(id));return '<div class="concern"><span class="dot"></span><p title="'+esc(plain(f.message))+'">'+esc(f.presentation?.summary??plain(f.title))+'</p>'+(id?'<button data-concern="'+esc(id)+'">Show</button>':'')+'</div>';}).join('')+'</section>';
 if(ideas.length)d+='<section class="builder-section"><h3>Ideas to save panels <small>'+ideas.length+'</small></h3>'+ideas.map(proposalHTML).join('')+'</section>';
 const order=stockOrder(current().built),qq=current().built.quantities;
 const tabs={};tabs.decisions=h+d;d='';
 d+='<section class="builder-section parts"><h3>Parts</h3>'+(order.length?'<ul class="stock-list">'+order.map(g=>'<li><span class="qty">'+g.count+'×</span><span class="sku">'+esc(layups[g.layup]??g.layup)+'<small>'+esc(g.sku)+'</small></span><span class="size">'+dim(g.width)+' × '+dim(g.length)+'</span></li>').join('')+'</ul>':'')+'<dl class="result-facts"><dt>CLT in the house</dt><dd>'+num(qq.clt.installedFt2,0)+' ft²</dd><dt>Pieces cut from stock</dt><dd>'+num(qq.clt.pieceCount,0)+'</dd><dt>Saw cuts</dt><dd>'+num(qq.clt.cutCount,0)+'</dd>'+(qq.framing.partitionAreaFt2>0?'<dt>Stud walls</dt><dd>'+num(qq.framing.partitionAreaFt2,0)+' ft²</dd>':'')+(qq.timber.beamCount+qq.timber.postCount>0?'<dt>Beams · posts</dt><dd>'+qq.timber.beamCount+' · '+qq.timber.postCount+'</dd>':'')+'</dl><div class="button-row">'+action('download-csv','Panel order (CSV)')+action('download-quantities','Full report (JSON)')+'</div></section>';
 if(priceData)d+=priceSectionHTML(estimateBuilt(preview?.project??project(),b,priceData),priceData,{builder:true});
 tabs.parts=d+openingsBuilderHTML(qq.openings,current().built.model,{dim,esc,num});
 tabs.overrides=overridesHTML()+expertHTML('panels')+'<section class="builder-section"><h3>Construction</h3><p class="metrics-note">Works out the panels, beams and posts again from the design, as if it had just been drawn.</p><div class="button-row">'+action('redo-construction','Redo the construction')+'</div></section>';
 tabs.loads=expertHTML('loads');
 tabs.notes='<section class="builder-section"><h3>Assumptions</h3>'+designAssumptions().map(t=>'<p class="metrics-note">'+esc(t)+'</p>').join('')+'</section><section class="builder-section"><h3>What this doesn’t check</h3><p class="metrics-note">Panels are picked from Sterling’s published span tables for preliminary selection. That is not a structural design: loads, connections, openings, foundations, hardware and prices still need an engineer and a supplier quote.</p>'+global.map(f=>'<p class="metrics-note"><strong>'+esc(plain(f.title))+'.</strong> '+esc(plain(f.message))+'</p>').join('')+'</section>'+(project().migrationNotes?.length?'<section class="builder-section"><h3>Notes from the imported file</h3>'+project().migrationNotes.map(n=>'<p class="metrics-note">'+esc(n)+'</p>').join('')+'</section>':'');
 patchHTML($('buildBody'),tabs[buildTab]??tabs.decisions);
}
// Every construction choice made by hand, with a way back to Auto.
function overridesHTML(){
 const p=project(),locks=p.construction?.locks??{},labels={wallPly:'Outside wall panels',floorPly:'Floor panels',roofPly:'Roof panels',floorAxis:'Floor panel direction',ridge:'Flat roof panel direction'};
 const walls=p.architecture.floors.flatMap(f=>f.walls.filter(w=>w.source!=='exterior').map(w=>({w,f})));
 const wallName=({w,f})=>{const n=w.roomIds.map(id=>f.rooms.find(r=>r.id===id)?.name).filter(Boolean);return 'Floor '+f.level+' · '+(n.length?n.join(' / ')+' wall':'Wall');};
 const count=Object.keys(locks).length+walls.filter(x=>x.w.locked).length;
 let h='<section class="builder-section"><h3>Overrides <small>'+(count?count+' set by hand':'everything automatic')+'</small></h3>';
 for(const [key,on] of Object.entries(locks))if(on)h+='<div class="override-row"><span class="name">'+esc(labels[key]??key)+'</span><span class="state locked">🔒 set by hand</span><button type="button" class="unlock" data-expert="'+key+':auto">Unlock</button></div>';
 h+=walls.map(x=>'<div class="override-row"><button type="button" class="name" data-select="'+esc(x.w.id)+'">'+esc(wallName(x))+'</button><span class="state'+(x.w.locked?' locked':'')+'">'+esc(types[x.w.construction]??x.w.construction)+(x.w.locked?' · 🔒':' · Auto')+'</span>'+(x.w.locked?'<button type="button" class="unlock" data-unlock-wall="'+esc(x.w.id)+'" data-level="'+x.f.level+'">Unlock</button>':'<span></span>')+'</div>').join('');
 if(count)h+='<div class="button-row" style="margin-top:10px">'+action('reset-locks','Reset all to Auto')+'</div>';
 return h+'</section>';
}
function describeAdjustments(r){return (r.adjustments??[]).map(a=>'The '+a.label+' is now '+a.toText+' instead of '+a.fromText+' so the house can be built').join('. ');}
// Construction is solved off-thread after every design edit and folded into that edit's Undo step.
// Where the app's own supports are, so a newly added post or beam can be shown once.
// Porch posts are announced once when a porch first needs them; the ridge beam is part of every gable roof and is not announced.
const supportKey=a=>a.id.startsWith('auto-porch-')?a.id:[a.kind,a.supportedFloor,a.axis,Math.round(a.position),...(a.columns??[]).map(c=>Math.round(c.at))].join(':');
let shownSupports=null;
function revealNewSupports(p){
 const auto=p.shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-')&&!a.id.startsWith('auto-ridge-')&&!a.id.startsWith('auto-stair-')),keys=new Set(auto.map(supportKey));
 if(shownSupports===null){shownSupports=keys;return;}
 const added=auto.filter(a=>!shownSupports.has(supportKey(a)));shownSupports=keys;
 if(!added.length)return;
 // Porch posts are announced as porch posts; they stand outside, so no look inside is needed.
 const porch=added.filter(a=>a.id.startsWith('auto-porch-'));
 if(porch.length===added.length){const ends=[...new Set(porch.map(a=>a.id.split('-')[2]))];toast('Added posts at the '+ends.join(' and ')+' porch to hold up its roof',{undo:false,followUp:true,action:{name:'show-support:'+supportKey(porch[0]),label:'Show'}});return;}
 // Overhang beams and posts stand outside under the overhang, so they too are announced in words without a look inside.
 const overhang=added.filter(a=>a.id.startsWith('auto-setback-overhang-'));
 if(overhang.length===added.length){const floors=[...new Set(overhang.map(a=>/-f(\d+)-/.exec(a.id)?.[1]))].join(' and '),posts=overhang.reduce((n,a)=>n+a.columns.length,0);toast('Added '+(overhang.length===1?'a beam':overhang.length+' beams')+' and '+posts+' post'+(posts===1?'':'s')+' under the floor '+floors+' overhang to hold it up',{undo:false,followUp:true,action:{name:'show-support:'+supportKey(overhang[0]),label:'Show'}});return;}
 const house=added.filter(a=>!a.id.startsWith('auto-porch-')),first=house[0],lvl=builderSupportLevel(p,first);
 // Say what went where, floor by floor: posts stand on the floor they are drawn on.
 const levels=[...new Set(house.map(a=>builderSupportLevel(p,a)))].sort((a,b)=>a-b);
 const parts=levels.map(l=>{const here=house.filter(a=>builderSupportLevel(p,a)===l),posts=here.reduce((n,a)=>n+(a.columns?.length??0),0),beams=here.filter(a=>a.kind==='beam_columns').length,walls=here.length-beams;
  return [beams?(beams===1?'a beam':beams+' beams')+(posts?' with '+posts+' post'+(posts===1?'':'s'):' resting on walls'):'',walls?(walls===1?'a load-bearing wall':walls+' load-bearing walls'):''].filter(Boolean).join(' and ')+' on floor '+l;});
 if(porch.length)parts.push('posts at the '+[...new Set(porch.map(a=>a.id.split('-')[2]))].join(' and ')+' porch');
 // A short look inside, so structure never appears where the person can't see it.
 canvas.peek(lvl,house.map(a=>a.id));
 toast('Added '+parts.join(', ')+' to hold up the house',{undo:false,followUp:true,action:{name:'show-support:'+supportKey(first),label:'Show'}});
}
// Construction is solved off-thread after every design edit and folded into that edit's Undo step.
function acceptSolve(r,{quiet=false,label=''}={}){
 // The solver works from the house as it was when it started; a look picked while it ran is kept.
 const own=project().look;keepSavedConstruction=false;pendingSolve=null;applyingSolve=true;try{edited(()=>session.replace(own?{...r.project,look:own}:r.project),{label});}finally{applyingSolve=false;}solveResult=r;sync({save:true,analyze:true});
 if(r.buildable)revealNewSupports(project());if(!quiet)announce('The app chose the construction.');requestSweeps();
}
function scheduleSolve(){
 clearTimeout(solveTimer);solveWorker?.terminate();solveWorker=null;solveBusy=true;solveError='';solveFailed=false;pendingSolve=null;
 const asStep=solveAsStep;solveAsStep=false;
 const state=current(),token=asStep?null:state.autoCorrectionTransaction,id=++solveId,input=state.project,signature=builderSignature(input),changed=[...changedKeys];changedKeys=[];
 renderResults();
 solveTimer=setTimeout(()=>{
  try{
   solveWorker=new Worker(new URL('./builder-autobuild-worker.mjs',import.meta.url),{type:'module'});
   solveWorker.onmessage=({data})=>{
    if(id!==solveId)return;solveWorker?.terminate();solveWorker=null;solveBusy=false;
    if(data.error){solveError=data.error;solveFailed=true;renderResults();return;}
    const r=data.result;if(r.inputSignature!==builderSignature(project())){renderResults();return;}
    if(r.signature===r.inputSignature){solveResult=r;autoNote=null;if(r.buildable)revealNewSupports(project());if(asStep)toast('The supports already fit this plan.',{undo:false});}
    else if(asStep){acceptSolve(r,{label:'Planned the supports'});toast(r.buildable?'Planned the supports around your walls and beams.':'Planned the supports. This plan still needs a change: see the card.');return;}
    else if(token&&canonical(current().autoCorrectionTransaction)===canonical(token)){
     try{session.applyAutoBuild(r.project,{expectedSignature:r.inputSignature,mergeWithPrevious:token});solveResult=r;autoNote=describeAdjustments(r)||null;announce(r.buildable?'Updated.':'This change needs a choice.');sync({analyze:true});requestSweeps();
      if(autoNote)toast(autoNote,{followUp:true});if(r.buildable)revealNewSupports(project());return;}
     catch(e){solveError=e.message;solveFailed=true;}
    }else if(!keepSavedConstruction){acceptSolve(r,{quiet:true});return;}
    else pendingSolve=r;
    renderResults();requestSweeps();
   };
   solveWorker.onerror=()=>{if(id!==solveId)return;solveWorker?.terminate();solveWorker=null;solveBusy=false;solveError='Construction solver unavailable';solveFailed=true;renderResults();};
   solveWorker.postMessage({id,type:'solve',project:input,catalog,joints,spanTables,changed});
  }catch(e){solveBusy=false;solveError=e.message;solveFailed=true;renderResults();}
 },120);
}
const canonical=value=>JSON.stringify(value,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
// Background sweeps find where the panel count changes along every slider. The slider just moved goes
// first, then the ones on screen, then the rest; any edit restarts the queue.
// New guidance never redraws the panel under someone who is dragging or typing; it waits for focus to leave.
let guidancePending=false;
function renderGuidance(){if(document.activeElement?.matches?.('input,select,textarea')){guidancePending=true;return;}guidancePending=false;renderHouse();}
document.addEventListener('focusout',()=>{if(guidancePending)setTimeout(()=>{if(guidancePending)renderGuidance();},0);});
const categoryKeys={size:k=>k==='length'||k==='width',floors:k=>/^height\d+$/.test(k)||k.startsWith('lowroof:'),roof:k=>['pitch','eaveOverhang','rakeOverhang'].includes(k)||k.startsWith('wing:'),porch:k=>/^recess/.test(k)};
function requestSweeps(){
 sweepWorker?.terminate();sweepWorker=null;const p=project(),signature=builderSignature(p),id=++sweepId;
 const rank=k=>changedKeys.includes(k)||movedKeys.includes(k)?0:categoryKeys[category]?.(k)?1:2;
 const mode=builderView?'full':'round',queue=sliderSpecs(p.shell).map(s=>s.key).filter(k=>sweeps[k]?.signature!==signature||(mode==='full'&&sweeps[k].mode!=='full')).sort((a,b)=>rank(a)-rank(b));
 const next=()=>{
  const key=queue.shift();if(!key||id!==sweepId){sweepWorker?.terminate();sweepWorker=null;return;}
  if(!sweepWorker){sweepWorker=new Worker(new URL('./builder-autobuild-worker.mjs',import.meta.url),{type:'module'});sweepWorker.onmessage=({data})=>{if(id!==sweepId)return;if(!data.error&&data.signature===builderSignature(project())){sweeps[data.key]={signature:data.signature,mode:data.mode,points:data.points,near:data.near,step:data.step,complete:data.complete};renderGuidance();}next();};}
  sweepWorker.postMessage({id,type:'slider',key,mode,project:p,catalog,joints,spanTables});
 };
 next();
}
function filesHTML(){
 const variants=store.listVariants();
 return '<section class="setting-section"><h3>This house</h3><p class="field-help">'+(storageAvailable?'Saved in this browser after every change.':'This browser can’t save. Download a file to keep your work.')+'</p><div class="button-row">'+action('export','Download house file','class="primary"')+action('import','Open a house file…')+'</div></section>'+
  '<section class="setting-section"><h3>Saved versions</h3><form data-form="variant" class="inline-form"><input name="name" required maxlength="120" placeholder="Name this version" aria-label="Version name">'+submit('Save')+'</form>'+variants.map(v=>{let thumb=null;try{thumb=localStorage.getItem('sterling-thumb:'+v.id);}catch{}const pic=thumb?'<img src="'+thumb+'" alt="">':'<span class="thumb-empty" aria-hidden="true"><svg viewBox="0 0 40 26"><path d="M8 24V12l12-8 12 8v12z"/></svg></span>';
   if(confirmRestore===v.id)return '<div class="variant-item confirming">'+pic+'<div class="variant-text"><strong title="'+esc(v.name)+'">Open “'+esc(v.name)+'”?</strong><small>It replaces the house on screen. Undo brings this one back.</small><div class="button-row"><button class="primary" data-restore="'+esc(v.id)+'">Open it</button><button data-cancel-restore>Cancel</button></div></div></div>';
   return '<div class="variant-item">'+pic+'<div class="variant-text"><strong title="'+esc(v.name)+'">'+esc(v.name)+'</strong><small>'+new Date(v.savedAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})+'</small><div class="button-row"><button data-ask-restore="'+esc(v.id)+'">Open…</button><button data-export-variant="'+esc(v.id)+'" title="Download">Download</button><button data-remove-variant="'+esc(v.id)+'" class="danger" title="Remove" aria-label="Remove '+esc(v.name)+'">×</button></div></div></div>';}).join('')+'</section>'+
  '<section class="setting-section"><h3>Start another house</h3><p class="field-help">Replaces this house. Undo brings it back.</p><div class="button-row">'+action('open-start','Choose a starter house…')+'</div></section>'+
  '<section class="setting-section"><h3>Units</h3><div class="segmented">'+[['feet','Feet & inches'],['inches','Inches']].map(([v,t])=>'<button type="button" data-units="'+v+'" aria-pressed="'+(units===v)+'">'+t+'</button>').join('')+'</div></section>'+
  '<section class="setting-section toggle-row"><div><h3>Builder view</h3><p>Shows and overrides how the house is built.</p></div><button type="button" data-action="toggle-builder" aria-pressed="'+builderView+'">'+(builderView?'On':'Off')+'</button></section>'+
  '';
}
function setBuilderView(on){
 builderView=Boolean(on);try{localStorage.setItem('sterling-builder-view',builderView?'1':'0');}catch{}
 document.body.classList.toggle('builder-view',builderView);$('builderBadge').hidden=!builderView;
 canvas?.setAudience(builderView?'builder':'home');if(!builderView&&tool==='zone')setTool('select');
 if(!builderView&&category==='build')setCategory('size');if(!builderView){detailsOpen=false;}
 renderDrawer();renderHouse();refreshSpatial();renderInspector();renderResults();renderRecommendation();
 // The builder view's track needs the full sweep; the homeowner buttons reuse whatever is current.
 if(session&&builderView)requestSweeps();
 if(builderView&&!analysis&&!analysisBusy)scheduleAnalysis({auto:false});
}
// What the app assumes, in Sterling's own wording where the documents give one. Shown in builder view and the package.
function designAssumptions(p=project()){
 const set=Object.fromEntries(Object.entries(p.shell.supportLayout.loads??{}).filter(([,v])=>v!==null&&v!==undefined)),l={...defaultLoads,...set};
 return [
  'Panels: Sterling TerraLam CLT, Southern Pine, V3+ grade, using Sterling’s published span tables and design values.',
  'Span is measured centreline to centreline. Sterling defines span as “the distance between supports rather than the entire panel length” (Spec Guide p14), and its grid examples run panels from support line to support line (Design Manual pp16–17).',
  'Floor panels sit between the walls, hung on ledgers or brackets, with no bearing length added to the panel (WoodWorks CLT connection details 4-8 and 4-9).',
  'Each cut piece keeps ¼″ of its panel’s length in reserve for Sterling’s ±¼″ length tolerance (Design Manual p8, Spec Guide p10).',
  'Floor loads: '+l.livePsf+' psf live and '+l.superimposedDeadPsf+' psf superimposed dead. Sterling’s tables already include the panel’s own weight (Spec Guide p14).',
  'Roof loads: Sterling publishes roof tables for snow only, so its '+l.snowPsf+' psf snow table with '+l.roofDeadPsf+' psf dead load stands in for the local roof load (Spec Guide p18).',
  'Roof panels may overhang a support by about 3 ft sideways and 5 ft along their span (Design Manual p35), which Sterling says depends on layup, location and the engineer of record.',
  'Beams and posts: glulam, 24F-V4 beams (bending '+GLULAM.FbPsi+' psi, shear '+GLULAM.FvPsi+' psi, stiffness '+GLULAM.EPsi/1e6+' million psi) and combination 2 posts ('+GLULAM.columnFcPsi+' psi), NDS reference values. Each beam carries the floor or roof halfway to the next support on each side plus anything standing on it; deflection is limited to span/'+DEFLECTION.floor.live+' under live load and span/'+DEFLECTION.floor.total+' in total for floors (span/'+DEFLECTION.roof.live+' and span/'+DEFLECTION.roof.total+' for roofs); snow load lasts longer than a day, so roof members get a 15% load-duration increase. Beams are held sideways by the panels on top; posts built into a wall are held by the wall. Beams stay at least '+Math.round(BEAM_HEADROOM_IN/12)+' ft above the floor; wood at '+GLULAM.densityPcf+' lb per cubic foot.',
  ...(p.architecture.floors.some(f=>f.stairs?.length)?['Stairs: risers at most 7¾″, 10½″ treads, at least 3′ wide, 6′ 8″ headroom under the stairwell beam, and a landing if one flight would rise more than 12′ 7″. The stairwell is cut out of the floor panels and its edges are carried by beams.']:[]),
 ];
}
// ---- The design package: what the homeowner takes to an engineer and a supplier. ----
const useFill={living:'#e8efe1',kitchen:'#f1ead9',dining:'#efe6d6',bedroom:'#e3ebf1',bath:'#e2eeee',office:'#ece8f2',garage:'#ebe9e3',closet:'#efefe8',laundry:'#e6eef0',other:'#f1f2ec'};
function planSVG(p,lvl){
 const s=p.shell,f=getFloor(p,lvl),L=s.length,W=s.width,pad=48,scale=Math.min(560/L,380/W),w=L*scale+pad*2,h=W*scale+pad*2;
 const X=x=>pad+x*scale,Y=y=>pad+(W-y)*scale,pts=poly=>poly.map(q=>X(q[0]).toFixed(1)+','+Y(q[1]).toFixed(1)).join(' ');
 let g='<rect x="'+X(0)+'" y="'+Y(W)+'" width="'+(L*scale)+'" height="'+(W*scale)+'" fill="none" stroke="#b7c3b3" stroke-dasharray="5 4"/>';
 let labels='';for(const r of f.rooms){const c=r.polygon.reduce((a,q)=>[a[0]+q[0]/r.polygon.length,a[1]+q[1]/r.polygon.length],[0,0]);g+='<polygon points="'+pts(r.polygon)+'" fill="'+(useFill[r.use]??useFill.other)+'"/>';labels+='<text x="'+X(c[0])+'" y="'+(Y(c[1])-3)+'" text-anchor="middle" font-size="12" font-weight="650" fill="#26342d">'+esc(r.name)+'</text><text x="'+X(c[0])+'" y="'+(Y(c[1])+12)+'" text-anchor="middle" font-size="11" fill="#566257">'+num(polygonAreaFt2(r.polygon),0)+' ft²</text>';}
 for(const z of f.zones)g+='<polygon points="'+pts(z.polygon)+'" fill="none" stroke="#b17429" stroke-dasharray="6 4"/>';
 for(const wall of f.walls)g+='<line x1="'+X(wall.a[0])+'" y1="'+Y(wall.a[1])+'" x2="'+X(wall.b[0])+'" y2="'+Y(wall.b[1])+'" stroke="#26342d" stroke-width="'+(wall.source==='exterior'?4:wall.open?.8:2)+'"'+(wall.open?' stroke-dasharray="4 4" stroke-opacity=".6"':' stroke-linecap="square"')+'/>';
 for(const o of f.openings??[]){const along=o.axis==='x'?0:1,q=(t)=>{const v=[...o.center];v[along]+=t;return v;},a=q(-o.width/2),b=q(o.width/2);
  g+='<line x1="'+X(a[0])+'" y1="'+Y(a[1])+'" x2="'+X(b[0])+'" y2="'+Y(b[1])+'" stroke="#fff" stroke-width="6"/>';
  g+=o.kind==='window'?'<line x1="'+X(a[0])+'" y1="'+Y(a[1])+'" x2="'+X(b[0])+'" y2="'+Y(b[1])+'" stroke="#5b8fb0" stroke-width="2"/>':'<line x1="'+X(a[0])+'" y1="'+Y(a[1])+'" x2="'+X(b[0])+'" y2="'+Y(b[1])+'" stroke="#9a6b3d" stroke-width="1.4" stroke-dasharray="3 2"/>';}
 // Stairs: treads and UP where they start, the dashed stairwell and DN on the floor above.
 for(const [st,from,up] of [...(f.stairs??[]).map(st=>[st,lvl,true]),...(p.architecture.floors.find(x=>x.level===lvl-1)?.stairs??[]).map(st=>[st,lvl-1,false])]){
  const sg=stairGeometry(s,from,st),rect=(r,attrs)=>'<rect x="'+X(r.x0)+'" y="'+Y(r.y1)+'" width="'+((r.x1-r.x0)*scale)+'" height="'+((r.y1-r.y0)*scale)+'" '+attrs+'/>';
  for(const r of up?sg.footprints:sg.openings)g+=rect(r,'fill="#fff" stroke="#8a5a2b" stroke-width="1.2"'+(up?'':' stroke-dasharray="4 3"'));
  if(up)for(const step of sg.steps)g+=rect(step,'fill="none" stroke="#8a5a2b" stroke-width=".7"');
  // UP sits on the first flight, DN on the top of the stairwell.
  const at=up?sg.footprints[0]:sg.openings.at(-1),lab=[(at.x0+at.x1)/2,(at.y0+at.y1)/2];
  g+='<text x="'+X(lab[0])+'" y="'+(Y(lab[1])+4)+'" text-anchor="middle" font-size="10" font-weight="700" fill="#8a5a2b" paint-order="stroke" stroke="#fff" stroke-width="3">'+(up?'UP':'DN')+'</text>';
 }
 for(const a of p.shell.supportLayout.assemblies){let al;try{al=builderSupportLevel(p,a);}catch{continue;}if(al!==lvl)continue;for(const c of a.columns??[]){const pt=a.axis==='length'?[c.at,a.position]:[a.position,c.at];g+='<rect x="'+(X(pt[0])-3)+'" y="'+(Y(pt[1])-3)+'" width="6" height="6" fill="#3f6f9e"/>';}}
 const u=s.ridge==='width'?1:0,front=u===0?'<text x="'+(X(0)-8)+'" y="'+Y(W/2)+'" text-anchor="end" font-size="11" font-weight="700" fill="#2f5a44">FRONT</text>':'<text x="'+X(L/2)+'" y="'+(Y(0)+22)+'" text-anchor="middle" font-size="11" font-weight="700" fill="#2f5a44">FRONT</text>';
 return '<svg viewBox="0 0 '+w.toFixed(0)+' '+h.toFixed(0)+'" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Floor '+lvl+' plan">'+g+labels.replaceAll('<text ','<text paint-order="stroke" stroke="#fff" stroke-width="3" ')+front+'<text x="'+X(L/2)+'" y="'+(Y(W)-12)+'" text-anchor="middle" font-size="11" fill="#566257">'+esc(dim(L))+'</text></svg>';
}
function openPackage({keepReceipt=false}={}){
 if(!keepReceipt)hideToast();selectObject(null);restoreFromPreview();
 const p=project(),b=current().built,s=p.shell,f=houseFacts(p),r=currentSolve(),q=b.quantities,name=$('houseName').value.trim()||'My house';
 let iso='',front='';try{iso=canvas.captureImage({preset:'iso'});front=canvas.captureImage({preset:'front'});}catch{}
 const rooms=p.architecture.floors.flatMap(fl=>fl.rooms.map(rm=>({fl,rm}))),openings=p.architecture.floors.flatMap(fl=>(fl.openings??[]).map(o=>({fl,o})));
 const size=poly=>{const xs=poly.map(v=>v[0]),ys=poly.map(v=>v[1]);return dim(Math.max(...xs)-Math.min(...xs))+' × '+dim(Math.max(...ys)-Math.min(...ys));};
 const order=stockOrder(b),loads={...defaultLoadsText(),...Object.fromEntries(Object.entries(s.supportLayout.loads??{}).filter(([,v])=>v!==null&&v!==undefined))},supports=s.supportLayout.assemblies,posts=supports.reduce((n,a)=>n+(a.columns?.length??0),0),beams=supports.filter(a=>a.kind==='beam_columns').length;
 const roofText=s.roof[0].toUpperCase()+s.roof.slice(1)+(s.roof==='flat'?'':' · '+pitchText(s.pitch))+' · eaves '+dim(s.eaveOverhang);
 const tileBtn=(name,label,sub,icon)=>'<button type="button" class="export-tile'+(name==='print-package'?' primary':'')+'" data-action="'+name+'"><svg viewBox="0 0 24 24" aria-hidden="true">'+icon+'</svg><span><strong>'+label+'</strong><small>'+sub+'</small></span></button>';
 let h='<div class="package-bar"><button type="button" class="text-button" data-action="close-package">← Back to designing</button><h2>Your design</h2><div class="export-tiles">'+tileBtn('print-package','Print or save as PDF','For an engineer or supplier','<path d="M7 8V3h10v5M7 17H4v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6h-3M7 14h10v7H7z"/>')+tileBtn('download-csv','Panel order','Spreadsheet (CSV)','<path d="M4 4h16v16H4zM4 10h16M4 15h16M10 4v16"/>')+tileBtn('export','House file','To open again later','<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13l3 3 3-3M12 9v7"/>')+'</div></div><article class="package">';
 // Before you send: anything still open, each with a way to it. Nothing here blocks printing.
 const open=notices(),asks=r&&!r.buildable;
 if(open.length||asks)h+='<section class="preflight"><h2>Before you send</h2><p class="note">'+(asks?'The house still needs a change before it can be built. ':'')+(open.length?open.length+' thing'+(open.length===1?'':'s')+' to look at. None of them stop you printing.':'')+'</p>'+(open.filter(n=>n.id.startsWith('issue:access:')).length>1?(()=>{const {commands}=accessDoors(p);return commands.length?'<div class="notice-all"><span>Give every room a way in</span><button class="primary" data-notice-fix="all-doors">Add '+commands.length+' doors</button></div>':'';})():'')+open.map(n=>'<div class="notice-row">'+issueIcon+'<div><strong>'+esc(n.title)+'</strong>'+(n.detail?'<small>'+esc(n.detail)+'</small>':'')+'</div><button class="text-button" data-notice-show="'+esc(n.id)+'">Show</button>'+(n.fix?'<button data-notice-fix="'+esc(n.id)+'">'+esc(n.fix.label)+'</button>':'')+'</div>').join('')+'</section>';
 h+='<header><div><h1>'+esc(name)+'</h1><p>House design from the Sterling house builder · '+new Date().toLocaleDateString(undefined,{year:'numeric',month:'long',day:'numeric'})+'</p></div><p>Sterling CLT · preliminary design</p></header>';
 if(r&&!r.buildable)h+='<section class="callout"><strong>This design still needs a change.</strong> '+esc(r.unresolved?'With this setup, '+r.unresolved+'.':'Some parts don’t fit Sterling panels.')+' Go back and pick one of the suggested fixes before ordering.</section>';
 h+='<section><div class="facts"><div class="fact"><strong>'+num(f.total,0)+' ft²</strong><span>floor area'+(f.floors>1?' on '+f.floors+' floors':'')+'</span></div><div class="fact"><strong>'+dim(s.length)+' × '+dim(s.width)+'</strong><span>footprint</span></div><div class="fact"><strong>'+(f.bedrooms||'—')+' · '+(f.baths||'—')+'</strong><span>bedrooms · bathrooms</span></div><div class="fact"><strong>'+f.doors+' · '+f.windows+'</strong><span>doors · windows</span></div></div><p class="note">Roof: '+esc(roofText)+'. Ceilings: '+s.storyHeights.map((v,i)=>'floor '+(i+1)+' '+dim(v)).join(', ')+'.</p></section>';
 if(iso)h+='<section><h2>The house</h2><div class="renders"><img src="'+iso+'" alt="The house in 3D"><img src="'+front+'" alt="Front view"></div></section>';
 h+='<section><h2>Floor plans</h2><div class="plans">'+p.architecture.floors.map(fl=>'<figure>'+planSVG(p,fl.level)+'<figcaption>Floor '+fl.level+(supports.some(a=>{try{return builderSupportLevel(p,a)===fl.level&&a.columns?.length;}catch{return false;}})?' · blue squares are posts':'')+'</figcaption></figure>').join('')+'</div></section>';
 h+='<section><h2>Rooms</h2><table><thead><tr><th>Floor</th><th>Room</th><th>Type</th><th>Size</th><th class="num">Area</th></tr></thead><tbody>'+(rooms.length?rooms.map(({fl,rm})=>'<tr><td>'+fl.level+'</td><td>'+esc(rm.name)+'</td><td>'+esc(roomUseNames[rm.use]??'—')+'</td><td>'+size(rm.polygon)+'</td><td class="num">'+num(polygonAreaFt2(rm.polygon),0)+' ft²</td></tr>').join(''):'<tr><td colspan="5">No rooms drawn yet.</td></tr>')+'</tbody></table></section>';
 // A turning stair's floor space and stairwell are L-shaped: the package gives their outer size and the stairwell's area.
 if(q.stairs?.length)h+='<section><h2>Stairs</h2><table><thead><tr><th>Floors</th><th class="num">Risers</th><th>Rise · tread</th><th>Shape</th><th>Width</th><th>Floor space</th><th>Stairwell</th></tr></thead><tbody>'+q.stairs.map(st=>{const turn=st.shape==='left'||st.shape==='right',size=v=>dim(v[0])+' × '+dim(v[1]);
  return '<tr><td>'+st.fromLevel+' → '+st.toLevel+'</td><td class="num">'+st.risers+'</td><td>'+formatFeetInches(st.riserIn).replace(/^0′ /,'')+' · '+formatFeetInches(st.treadIn).replace(/^0′ /,'')+'</td><td>'+stairShapeWords(st).replace(/^./,c=>c.toUpperCase())+'</td><td>'+dim(st.widthIn)+'</td><td>'+size(st.footprintIn)+'</td><td>'+(turn?'L-shaped, '+st.openingAreaFt2.toFixed(0)+' ft² within '+size(st.openingIn):size(st.openingIn))+'</td></tr>';}).join('')+'</tbody></table></section>';
 if(openings.length)h+='<section><h2>Doors and windows</h2><table><thead><tr><th>Floor</th><th>Type</th><th>Width × height</th><th>Sill</th><th>Over it</th></tr></thead><tbody>'+openings.map(({fl,o})=>{const hd=q.openings?.headers?.find(x=>x.openingId===o.id),inch2=v=>Math.round(v*1000)/1000+'″';return '<tr><td>'+fl.level+'</td><td>'+styleName(o)+'</td><td>'+dim(o.width)+' × '+dim(o.height)+'</td><td>'+(o.kind==='window'?dim(o.sill):'—')+'</td><td>'+(hd?(hd.framing?'Flat framed header':hd.ok?'Glulam header '+inch2(hd.widthIn)+' × '+inch2(hd.depthIn)+' (preliminary)':'No header fits'):'—')+'</td></tr>';}).join('')+'</tbody></table><p class="field-help">Doors, windows and garage doors are machined out of the wall panels, which are still ordered whole. Header sizes are preliminary; an engineer confirms them and the panel around each opening.</p></section>';
  // Beams and posts, sized from the loads they carry.
 let sized=[];try{sized=sizeSupports(p,{...defaultLoads,...Object.fromEntries(Object.entries(s.supportLayout.loads??{}).filter(([,v])=>v!==null&&v!==undefined))}).report;}catch{}
 const inchText=v=>{const e=Math.round(v*8);return Math.floor(e/8)+['','⅛','¼','⅜','½','⅝','¾','⅞'][e%8]+'″';},where=x=>x.overhang?'Under the floor '+x.supportedFloor+' overhang':({ridge:'Ridge',header:'Stairwell edge',porch:'Porch',beam:x.supportedFloor==='roof'?'Under the roof':'Under floor '+x.supportedFloor}[x.kind]);
 if(sized.length)h+='<section><h2>Beams and posts</h2><table><thead><tr><th>Where</th><th>Glulam beam</th><th>Longest span</th><th>Load</th><th>Posts</th></tr></thead><tbody>'+sized.map(x=>'<tr><td>'+where(x)+' · floor '+x.level+'</td><td>'+inchText(x.widthIn)+' × '+inchText(x.depthIn)+(x.ok?'':' <strong>over limit</strong>')+'</td><td>'+(x.spanIn>0?dim(x.spanIn):'on walls')+'</td><td class="num">'+num(x.totalPlf,0)+' lb/ft</td><td>'+(x.posts.length?x.posts.map(q=>inchText(q.widthIn)+' × '+inchText(q.depthIn)+' ('+num(q.loadLb/1000,1)+'k lb)').join(', '):'none')+'</td></tr>').join('')+'</tbody></table><p class="field-help">Preliminary sizes from basic mechanics with the assumptions below; an engineer confirms them and designs the connections.</p></section>';
 h+='<section><h2>Parts</h2><table><thead><tr><th class="num">Qty</th><th>Sterling CLT panel</th><th>Product</th><th>Panel size</th></tr></thead><tbody>'+order.map(g=>'<tr><td class="num">'+g.count+'</td><td>'+esc(layups[g.layup]??g.layup)+'</td><td>'+esc(g.sku)+'</td><td>'+dim(g.width)+' × '+dim(g.length)+'</td></tr>').join('')+'</tbody></table><table style="margin-top:10px"><tbody><tr><td>CLT installed</td><td class="num">'+num(q.clt.installedFt2,0)+' ft²</td></tr>'+(q.openings?.cutoutFt2>0?'<tr><td>Taken out of those panels for openings</td><td class="num">'+num(q.openings.cutoutFt2,0)+' ft²</td></tr>':'')+(q.framing.partitionAreaFt2>0?'<tr><td>Stud partition walls</td><td class="num">'+num(q.framing.partitionAreaFt2,0)+' ft²</td></tr>':'')+(beams||posts?'<tr><td>Beams · posts (sizes above)</td><td class="num">'+beams+' · '+posts+'</td></tr>':'')+'</tbody></table></section>';
 const cost=priceData?estimateBuilt(p,b,priceData):null;if(cost)h+=priceSectionHTML(cost,priceData);
 // Openings in the CLT shell or a CLT wall need engineering review; doors in stud partitions do not.
 const hostOf=(fl,o)=>{const along=o.axis==='x'?0:1,across=1-along;return fl.walls.find(w=>(Math.abs(w.a[1]-w.b[1])<1e-6?'x':'y')===o.axis&&Math.abs(w.a[across]-o.center[across])<1e-3&&o.center[along]>=Math.min(w.a[along],w.b[along])-1e-3&&o.center[along]<=Math.max(w.a[along],w.b[along])+1e-3);};
 const inClt=openings.filter(({fl,o})=>{const w=hostOf(fl,o);return !w||w.source==='exterior'||['clt','beam_clt','mixed'].includes(w.construction);}).length;
 const checks=['Floor and roof panels are chosen from Sterling’s published span tables for evenly spread loads. Point loads from posts above are not part of those tables.',
  'Wall panel capacity is not covered by Sterling’s published span tables.',
  ...(inClt?[inClt+' door and window opening'+(inClt===1?' is':'s are')+' cut into CLT walls, each with a preliminary glulam header. Openings take load-carrying wood out of the panel; the panel around each one, its bearing and its connections are not checked yet.']:[]),
  ...(beams||posts?['The '+(beams?beams+' beam'+(beams===1?'':'s'):'')+(beams&&posts?' and ':'')+(posts?posts+' post'+(posts===1?'':'s'):'')+' shown are placeholders: sizes, grade, bearing and footings need design.']:[]),
  ...supports.filter(a=>a.id.startsWith('auto-ridge-')).map(a=>'The ridge beam spans '+dim(a.end-a.start)+' between the gable walls. Its size, and whether it needs posts along the way, needs design.'),
  ...(q.timber?.hipFraming?.compound&&q.timber.hipFraming.items.length?[compoundFramingCheck(q.timber.hipFraming)]:(s.roof==='hip'?[(h=>h?.items?.length?'Hip roof: '+h.hipCount+' hip beams ('+dim(h.hipLengthIn/Math.max(1,h.hipCount))+' each along the slope)'+(h.ridgeCount?', a '+dim(h.ridgeLengthIn)+' ridge beam':'')+' and '+h.postCount+' post'+(h.postCount===1?'':'s')+' are modelled. The hip sections are placeholders: their sizes, the hip, ridge and corner connections, the outward push at the wall corners and what carries the posts need design.'+(h.needsDesign.length?' '+h.needsDesign.join(' '):''):'Hip roof: the hip and ridge beams that carry the roof panels could not be placed for this outline. Their layout, sizes and supports need design.')(q.timber?.hipFraming)]:[])),
  cost?'Panel availability, lead time and a firm price: ask Sterling or your supplier for a quote. The cost above is approximate, from public online prices, and is not a quote.':'Panel availability, lead time and price: ask Sterling or your supplier for a quote. No prices are included here.'];
 try{h+=finishesHTML(lookOf(p),finishQuantities(p,b));}catch{}
 h+='<section><h2>What still needs engineering</h2><ul class="checklist">'+checks.map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul></section>';
 h+='<section><h2>Connections and lateral design</h2><p class="note">Not sized yet. No connector sizes or quantities are given here.</p><ul class="checklist">'+[
  'Panel-to-panel seams in walls, floors and roof ('+({recessed_spline:'plywood splines',half_lap:'half-laps',butt:'butt joints'}[s.joint]??'panel joints')+') and their screws.',
  'Floor-to-wall supports: ledgers or brackets where floor panels meet the walls.',
  'Wall straps, which Sterling says “are required at wall applications”, and angles anchoring each wall to the curb or foundation (Design Manual p23).',
  ...((n=>n?['Post bases and post-to-beam connections for the '+n+' post'+(n===1?'':'s')+(q.timber?.hipFraming?.postCount?', the hip roof’s posts included':'')+'.']:[])(posts+(q.timber?.hipFraming?.postCount??0))),
  'Roof-to-wall connections, including resistance to uplift.',
  'The floors and roof working as diaphragms and the walls as shear walls, carrying wind and earthquake loads to the foundation.'].map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul></section>';
 h+='<section><h2>Assumptions</h2><ul class="checklist">'+designAssumptions(p).map(c=>'<li>'+esc(c)+'</li>').join('')+'</ul></section>';
 h+='<section><h2>Files</h2><div class="downloads">'+action('download-csv','Panel order (CSV)')+action('export','House file (JSON)')+action('download-quantities','Full technical report (JSON)')+'</div></section></article>';
 $('designPackage').innerHTML=h;$('designPackage').hidden=false;$('designPackage').scrollTop=0;
}
const defaultLoadsText=()=>({livePsf:40,superimposedDeadPsf:20,snowPsf:30});
// ---- Start screen: complete starter houses, so nobody begins at an empty box. ----
function openStart(){
 $('startScreen').innerHTML='<div class="start-card"><h1>'+(session?'Start a new house':'What would you like to build?')+'</h1><p>'+(session?'Pick a starting point, or Blank for an empty house. Your current house stays one Undo away; File → Save to file keeps a copy.':'Pick a starting point. You can change everything about it.')+'</p><div class="starters">'+starters.map(st=>'<button type="button" class="starter" data-starter="'+st.id+'">'+st.svg+'<strong>'+esc(st.name)+'</strong><span>'+esc(st.summary)+'</span></button>').join('')+'</div><div class="start-foot"><p>Sterling CLT panels · construction is worked out for you as you design.</p>'+(session?action('close-start','Keep my current house'):'')+'</div></div>';
 $('startScreen').hidden=false;
}
function startHouse(id){
 const st=starters.find(x=>x.id===id);let base=starterProject(id);try{base=addAccessDoors(base);}catch{}const next=solvedNow(base);
 $('startScreen').hidden=true;openDrawer(null);selection=null;level=1;homeView=null;shownSupports=null;
 const previous=session&&current()?.historyDepth>0?$('houseName').value:null;
 edited(()=>session.replace(next),{label:'Started from '+(id==='blank'?'an empty house':st.name)});
 const name=id==='blank'?'My house':st.name;
 // The name goes with the house: undoing a fresh start brings the old name back too.
 if(previous!==null)startNames.set(current().historyDepth,{before:previous,after:name});
 setHouseName(name);
 setTool('select');setCategory('size');canvas.setPreset('iso');canvas.fit();revealNewSupports(project());
 try{if(!localStorage.getItem('sterling-gestures-seen'))toggleGestures(true);}catch{}
 if(previous)toast('Started a new house. Undo brings back '+previous+'.');
}
function scheduleAnalysis({auto=true}={}){
 clearTimeout(analysisTimer);worker?.terminate();worker=null;analysis=null;stockRepair=null;analysisBusy=true;analysisError='';analysisId++;
 refreshSpatial();renderRecommendation();clearTimeout(attentionTimer);renderReviewCount();if(drawer==='review')renderDrawer();
 const id=analysisId,captured=auto?pendingCorrection:null,context={level:selection?.level??recentEdit?.level??level,objectIds:[...focusedIds]};
 analysisTimer=setTimeout(()=>{
  try{
   worker=new Worker(new URL('./builder-assist-worker.mjs',import.meta.url),{type:'module'});
   worker.onmessage=({data})=>{
    if(id!==analysisId)return;worker?.terminate();worker=null;analysisBusy=false;
    if(data.error)analysisError=data.error;
    else if(data.result.signature===builderSignature(project())){
     analysis=data.result;stockRepair=selectBuilderAutoCorrection(project(),analysis);attention.update({...analysis,proposals:availableProposals()});
     const state=current(),p=automaticLayout&&captured&&pendingCorrection===captured&&state.revision===captured.revision&&builderSignature(state.project)===captured.signature?stockRepair:null;
     pendingCorrection=null;
     if(p){try{
      session.applyAutoCorrection(p,{expectedSignature:captured.signature,mergeWithPrevious:captured.transaction});if(recentEdit)recentEdit.signature=builderSignature(project());
      const d=p.deltas,stock=d.unassignedCount<0?num(-d.unassignedCount,0)+' panels now fit stock':d.stockCount<0?num(d.stockCount,0)+' stock panels':d.purchasedCltVolumeIn3<0?num(-d.purchasedCltVolumeIn3/1728,1)+' ft³ less stock':d.unassignedCount<0?num(-d.unassignedCount,0)+' panels now fit':'shorter floor blanks';
      activity='Panels adjusted · '+stock+(d.cutCount>0?' · +'+num(d.cutCount,0)+' cut'+(d.cutCount===1?'':'s'):'');announce(activity);sync();return;
     }catch(e){analysisError='Panel layout kept: '+e.message;}}
    }
    renderReviewCount();refreshSpatial();renderRecommendation();if(drawer==='review')renderDrawer();
   };
   worker.onerror=()=>{if(id!==analysisId)return;worker?.terminate();worker=null;analysisBusy=false;analysisError='Analysis unavailable';renderRecommendation();if(drawer==='review')renderDrawer();};
   worker.postMessage({id,project:project(),catalog,joints,context});
  }catch(e){analysisBusy=false;analysisError=e.message;renderRecommendation();if(drawer==='review')renderDrawer();}
 },300);
}
function compactDeltas(p){
 const d=p.deltas;if(!d)return '';
 const n=v=>num(Math.abs(v),0),plural=(v,word)=>n(v)+' '+word+(Math.abs(v)===1?'':'s'),signed=(v,word)=>(v>0?'+':'−')+plural(v,word),items=[];
 if(d.unassignedCount<0)items.push(plural(d.unassignedCount,'panel')+' now fit stock');
 else if(d.stockCount===null)items.push('Panel count unavailable');
 else if(d.stockCount<0)items.push(n(d.stockCount)+' fewer panel'+(d.stockCount===-1?'':'s'));
 else if(d.stockCount>0)items.push(n(d.stockCount)+' more panel'+(d.stockCount===1?'':'s'));
 else if(d.purchasedCltVolumeIn3<0)items.push(num(-d.purchasedCltVolumeIn3/1728,1)+' ft³ less CLT bought');
 else items.push('Same panel count');
 if(d.cutCount)items.push(signed(d.cutCount,'saw cut'));
 if(d.footprintAreaFt2)items.push((d.footprintAreaFt2>0?'+':'−')+n(d.footprintAreaFt2)+' ft² footprint');
 if(d.roomAreaFt2)items.push((d.roomAreaFt2>0?'+':'−')+n(d.roomAreaFt2)+' ft² room area');
 if(d.beamCount)items.push(signed(d.beamCount,'beam'));if(d.postCount)items.push(signed(d.postCount,'post'));
 return items.map(t=>'<span>'+esc(t)+'</span>').join('');
}
function renderRecommendation(){
 if(!session)return;const p=comparison?.proposal??liveProposal,live=$('recommendation');
 // Ideas and confirmations of construction changes belong to builder view, in the Build step.
 if(!builderView||!live){if(!builderView)$('fixEvidence').hidden=true;scheduleAttentionWake();return;}
 if(!p){
  live.hidden=!activity;live.className='suggestion activity';
  live.innerHTML=activity?'<strong role="status">'+esc(activity)+'</strong>':'';
  scheduleAttentionWake();return;
 }
 live.hidden=false;live.className='suggestion';
 let html=(activity?'<p class="suggestion-activity" role="status">'+esc(activity)+'</p>':'')+'<span class="eyebrow">'+(comparison?'Previewing idea':'Idea')+'</span><strong role="status">'+esc(proposalTitle(p))+'</strong><p>'+esc(proposalSummary(p))+'</p><div class="live-deltas">'+compactDeltas(p)+'</div><div class="live-actions">';
 if(comparison)html+='<div class="compare-switch">'+['baseline','candidate','ghost'].map(v=>'<button data-compare-view="'+v+'" aria-pressed="'+(comparisonView===v)+'">'+({baseline:'Now',candidate:'After',ghost:'Overlay'}[v])+'</button>').join('')+'</div>';
 html+='<button class="primary" data-action="apply-proposal">'+esc(p.presentation?.actionLabel??'Apply')+'</button>'+(comparison?action('cancel-compare','Stop preview'):'<button data-compare="'+esc(p.id)+'">Preview</button>')+'<button class="text-button" data-action="fix-details">Details</button>'+(comparison?'':'<button class="icon-button push" data-dismiss="'+esc(p.id)+'" title="Don’t suggest this again unless the house changes" aria-label="Dismiss this idea">×</button>')+'</div>';
 live.innerHTML=html;scheduleAttentionWake();
}
function startComparison(id){
 pendingCorrection=null;const p=availableProposals().find(p=>p.id===id);if(!isBuilderProposalCurrent(project(),p))throw Error('This fix is stale. Wait for the current analysis.');
 comparison={proposal:p,built:compareBuilderProjects(project(),p.project,catalog,joints)};comparisonView='candidate';showComparison('candidate');openDrawer(null);renderRecommendation();
}
function showComparison(view){
 if(!comparison)return;comparisonView=view;const b=view==='candidate'?comparison.built.candidate:comparison.built.baseline;
 canvas.setProject(b.project,b);canvas.setFloor(level,{lowerContext:$('lowerContext').checked});canvas.setSelection(selection);canvas.setFindings(displayedFindings(),{affectedIds:comparison.proposal.affectedIds??[]});
 canvas.setComparison(view==='ghost'?comparison.built.candidate:null,{changedIds:comparison.proposal.descriptor?.kind==='boundary'?comparison.proposal.descriptor.wallIds:comparison.built.changedIds,active:true});canvas.setTool(tool);
 $('comparisonBadge').hidden=false;$('comparisonBadge').textContent=view==='candidate'?'Previewing: after the change':view==='ghost'?'Previewing: change overlaid':'Previewing: as it is now';$('canvasHelp').textContent=toolHelp[tool];renderRecommendation();renderDrawer();
}
// History: every Undo step with what it did. Picking a row moves Undo to that point; later steps stay as Redo.
function toggleHistory(force){const m=$('historyMenu'),open=force??m.hidden;m.hidden=!open;$('historyButton').setAttribute('aria-expanded',String(open));if(open)renderHistory();}
function renderHistory(){
 if($('historyMenu').hidden)return;
 const st=current(),depth=st.historyDepth,top=depth+st.futureDepth,rows=[];
 for(let d=top;d>=Math.max(0,top-24);d--){const text=d===0?'Where this session started':historyLabels[d]??'An earlier change';rows.push('<button type="button" data-history="'+d+'" class="history-row'+(d===depth?' current':d>depth?' undone':'')+'" aria-current="'+(d===depth)+'"><span>'+esc(text)+'</span><small>'+(d===depth?'Now':d>depth?'Undone · Redo':'')+'</small></button>');}
 patchHTML($('historyMenu'),'<header><strong>Recent changes</strong><small>'+(storageAvailable?'Saved in this browser':'Not saved')+'</small></header><div class="history-list">'+rows.join('')+'</div>');
}
// One step back or forward, from the buttons, the keys or a receipt: the receipt says what changed and offers the way back.
const startNames=new Map();
function setHouseName(name){$('houseName').value=name;try{localStorage.setItem('sterling-house-name',name);}catch{}}
// After moving through History, the house name is the one given at the latest fresh start at or before this step.
function syncHouseName(from,to){
 if(from===to)return;const lo=Math.min(from,to),hi=Math.max(from,to),crossed=[...startNames.keys()].filter(k=>k>lo&&k<=hi);if(!crossed.length)return;
 if(to<from){const k=Math.min(...crossed);setHouseName(startNames.get(k).before);}else{const k=Math.max(...crossed);setHouseName(startNames.get(k).after);}
}
function stepName(d){return d===0?'where this session started':(historyLabels[d]??'the last change').replace(/^./,c=>c.toLowerCase());}
function stepHistory(dir){
 const st=current();if(dir<0?!st.canUndo:!st.canRedo)return;
 const name=stepName(dir<0?st.historyDepth:st.historyDepth+1);
 edited(()=>dir<0?session.undo():session.redo(),{nav:true});syncHouseName(st.historyDepth,current().historyDepth);
 // Supports that come back with an Undo are part of that house, not new ones to announce.
 shownSupports=null;revealNewSupports(project());
 toast((dir<0?'Undid: ':'Redid: ')+name,dir<0?{undo:false,action:{name:'redo-step',label:'Redo'}}:{undo:true});
}
function goToHistory(k){
 const from=current().historyDepth;edited(()=>{let st=current();while(st.historyDepth>k&&st.canUndo){session.undo();st=current();}while(st.historyDepth<k&&st.canRedo){session.redo();st=current();}},{nav:true});syncHouseName(from,current().historyDepth);shownSupports=null;revealNewSupports(project());
 renderHistory();announce('Moved to: '+(k===0?'the start':historyLabels[k]??'an earlier change'));
}
// How to move around: shown once, then on ? in the dock.
function toggleGestures(force){
 const el=$('gestureHelp'),open=force??el.hidden;el.hidden=!open;if(!open){try{localStorage.setItem('sterling-gestures-seen','1');}catch{}return;}
 const card=(icon,title,text)=>'<div class="gesture"><svg viewBox="0 0 40 40" aria-hidden="true">'+icon+'</svg><strong>'+title+'</strong><span>'+text+'</span></div>';
 const mouse='<rect x="11" y="5" width="18" height="30" rx="9"/><path d="M20 5v10M11 15h18"/>';
 el.innerHTML='<header><strong>Moving around the house</strong><button class="icon-button" data-action="gesture-help" aria-label="Close">×</button></header><div class="gestures">'+
  card(mouse+'<rect x="18" y="8" width="4" height="6" rx="2" class="hot"/>','Pan','Hold the middle button (the wheel) and drag')+
  card(mouse+'<rect x="18" y="8" width="4" height="6" rx="2" class="hot"/><path d="M3 30h7" class="hot"/>','Orbit','Hold Shift, then middle-drag')+
  card(mouse+'<path d="M20 7v6M17.5 9.5 20 7l2.5 2.5" class="hot"/>','Zoom','Scroll the wheel')+
  card(mouse+'<rect x="20" y="5" width="9" height="10" rx="3" class="hot"/>','More actions','Right-click a room, wall or door')+
  '</div><p class="gesture-foot"><kbd>F</kbd> fits the house · <kbd>T</kbd> switches 3D and plan · <kbd>Esc</kbd> stops a tool</p><div class="button-row"><button class="primary" data-action="gesture-help">Got it</button></div>';
}
// Right-click: the same verbs as the selected object's card, at the pointer.
function showContextMenu(x,y){
 const o=object(),k=selection?.kind;if(!o)return;
 const item=(attrs,label,key='')=>'<button type="button" role="menuitem" '+attrs+'><span>'+label+'</span>'+(key?'<kbd>'+key+'</kbd>':'')+'</button>',del=item('data-action="delete" class="danger"','Delete','⌫'),rule='<hr>';
 let h='';
 if(k==='wall')h=(o.open?item('data-open-boundary="false"','Put a wall here'):item('data-action="wall-add:door"','Add a door')+item('data-action="wall-add:window"','Add a window')+item('data-action="split-wall"','Split in two')+item('data-open-boundary="true"','Open it up, no wall'))+rule+del;
 else if(k==='exterior')h=item('data-action="wall-add:door"','Add a door')+item('data-action="wall-add:window"','Add a window');
 else if(k==='room')h=item('data-action="room-type"','Change room type…')+item('data-action="rename-room"','Rename…')+item('data-toggle-keep',o.locked?'Let it resize with the house':'Keep this size')+rule+del;
 else if(k==='opening')h=(o.kind!=='window'&&o.kind!=='garage_door'?item('data-opening="swing:'+(o.swing==='in'?'out':'in')+'"',o.swing==='in'?'Open outwards':'Open inwards')+item('data-opening-kind="'+(o.kind==='door'?'double_door':'door')+'"',o.kind==='door'?'Make it a double door':'Make it a single door')+rule:'')+del;
 else if(k==='stair')h=item('data-stair="turn"','Turn')+item('data-stair="flip"','Reverse')+rule+del;
 else if(k==='zone'||k==='column')h=del;
 else return;
 const el=$('contextMenu'),stage=$('canvasStage').getBoundingClientRect();el.innerHTML=h;el.hidden=false;menuOpen=false;renderObjectMenu();
 el.style.left=Math.min(stage.width-el.offsetWidth-8,x-stage.left)+'px';el.style.top=Math.min(stage.height-el.offsetHeight-8,y-stage.top)+'px';
 el.querySelector('button')?.focus({preventScroll:true});
}
function hideContextMenu(){const el=$('contextMenu');if(el.hidden)return;el.hidden=true;if(selection){menuOpen=true;renderObjectMenu();}}
function download(name,value,mime='application/json'){
 const blob=new Blob([typeof value==='string'?value:JSON.stringify(value,null,2)],{type:mime}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);announce('Downloaded '+name);
}
function submitForm(form){
 const o=object(),f=form.dataset.form,at={level:selection?.level??level,id:o?.id};
 if(comparison&&f!=='variant')cancelComparison();
 if(f==='draw'){
  const a=[dValue(form,'ax'),dValue(form,'ay')],c=tool==='column'?{type:'addColumn',level,point:a}:{type:tool==='room'?'addRoom':tool==='zone'?'addZone':'addWall',level,a,b:[dValue(form,'bx'),dValue(form,'by')]};
  if(form.elements.namedItem('name'))c.name=form.elements.namedItem('name').value;
  addAndSelect(c);return;
 }
 if(f==='variant'){const v=store.saveVariant(form.elements.name.value,project());try{localStorage.setItem('sterling-thumb:'+v.id,canvas.captureImage({preset:'iso',width:288,height:180,type:'image/jpeg',quality:.8}));}catch{}renderDrawer();announce('Saved “'+v.name+'”');return;}
 if(f==='wall'){updateObject('setWall',{bearing:form.elements.bearing.checked?'candidate':'nonbearing',locked:form.elements.locked.checked});return;}
 if(f==='support'){
  const patch={axis:form.elements.axis.value,position:dValue(form,'position'),start:dValue(form,'start'),end:dValue(form,'end')};
  if(o.kind==='bearing_wall')patch.layup=form.elements.layup.value;
  else{patch.beam={material:form.elements.beamMaterial.value,width:parseInches(form.elements.beamWidth.value),depth:parseInches(form.elements.beamDepth.value)};patch.columns=o.columns.map((p,i)=>({id:p.id,at:dValue(form,'postAt'+i),material:form.elements.namedItem('postMaterial'+i).value,width:parseInches(form.elements.namedItem('postWidth'+i).value),depth:parseInches(form.elements.namedItem('postDepth'+i).value)}));}
  command({type:'setSupport',...at,patch});announce('Exact support dimensions applied. Undo restores the original assembly.');return;
 }
 if(f==='moveSupport'){command({type:'moveSupport',...at,delta:[dValue(form,'dx'),dValue(form,'dy')]});return;}
 if(f==='mixed'){
  let start=0;const segments=o.segments.map((_,i)=>{const end=nValue(form,'end'+i)/100,item={t0:start,t1:end,construction:form.elements.namedItem('construction'+i).value};start=end;return item;});
  command({type:'setWall',...at,patch:{segments}});return;
 }
 if(f==='opening'){const patch={width:dValue(form,'width'),height:dValue(form,'height')};if(form.elements.sill)patch.sill=dValue(form,'sill');command({type:'setOpening',...at,patch});return;}
 if(f==='room'){updateObject('setRoom',{name:form.elements.name.value,locked:form.elements.locked.checked});return;}
 if(f==='zone'){updateObject('setZone',{name:form.elements.name.value,minHeadroomIn:form.elements.headroom.value.trim()?dValue(form,'headroom'):null});return;}
 if(f==='column'){
  const targetLocked=form.elements.locked.checked,commands=[];
  if(o.locked&&!targetLocked)commands.push({type:'setColumn',...at,patch:{locked:false}});
  const point=[dValue(form,'x'),dValue(form,'y')];
  if(point.some((v,i)=>v!==o.point[i]))commands.push({type:'moveColumn',...at,point});
  commands.push({type:'setColumn',...at,patch:{width:parseInches(form.elements.width.value),depth:parseInches(form.elements.depth.value),locked:targetLocked}});
  command({type:'batch',commands});return;
 }
 if(f==='moveWall'){command({type:'moveWall',...at,delta:[dValue(form,'dx'),dValue(form,'dy')]});return;}
 if(f==='stretch'){const end=form.elements.end.value,point=[...o[end]],axis=o.a[1]===o.b[1]?0:1;point[axis]=dValue(form,'position');command({type:'stretchWall',...at,end,point});return;}
 if(f==='split'){command({type:'splitWall',...at,t:nValue(form,'split')/100});return;}
 if(f==='step'){command({type:'setShell',shell:addFootprintStep(project().shell,o.exteriorId,{startIn:dValue(form,'start'),lengthIn:dValue(form,'length'),depthIn:dValue(form,'depth')})});return;}
 if(f==='exterior'){
  // An upper floor's outside wall moves that floor's own outline (floor outlines), like dragging it on the plan.
  if(at.level>1){const offset=dValue(form,'offset');if(offset)floorOutlineDrag({level:at.level,id:o.exteriorId,offsetIn:offset});return;}
  const offset=dValue(form,'offset'),len=dValue(form,'length'),edge=enclosureEdges(project().shell).find(e=>e.id===o.exteriorId);
  // Compute both shell changes before one commit so Move/resize remains atomic.
  let p=project();if(offset){const {pushEnclosureWall}=footprintAPI;p=applyBuilderCommand(p,{type:'setShell',shell:pushEnclosureWall(p.shell,o.exteriorId,offset)});}
  if(Math.abs(len-edge.length)>1e-8)p=applyBuilderCommand(p,{type:'setShell',shell:setEnclosureWallLength(p.shell,o.exteriorId,len)});
  command({type:'setShell',shell:p.shell});return;
 }
 if(f==='settings'){
  const r={minAreaFt2:nValue(form,'minArea'),lockFootprint:form.elements.lockFootprint.checked,lockLength:form.elements.lockLength.checked,lockWidth:form.elements.lockWidth.checked};
  if(form.elements.legacyMinimum)r.minLegacyFootprintAreaFt2=nValue(form,'legacyMinimum');
  let s=copy(project().shell);
  const count=nValue(form,'stories');s.storyHeights=Array.from({length:count},(_,i)=>form.elements.namedItem('height'+i)?dValue(form,'height'+i):s.storyHeights.at(-1));
  for(const key of ['roof','ridge','floorAxis','wallPly','floorPly','roofPly','joint'])s[key]=form.elements.namedItem(key).value;
  s.pitch=s.roof==='flat'?0:nValue(form,'pitch');s.eaveOverhang=dValue(form,'eave');s.rakeOverhang=dValue(form,'rake');s.kerf=parseInches(form.elements.kerf.value);s.splinePanelGap=parseInches(form.elements.gap.value);s.splineThickness=form.elements.spline.value.trim()?parseInches(form.elements.spline.value):null;
  for(const end of ['front','back'])s.recess[end]=form.elements.namedItem(end+'Enabled').checked?{depth:dValue(form,end+'Depth'),segment:form.elements.namedItem(end+'Partial').checked?{start:dValue(form,end+'Start'),width:dValue(form,end+'Width')}:null,balconyFloor:Number(form.elements.namedItem(end+'Balcony').value)||null,accessRequired:form.elements.namedItem(end+'Access').checked}:null;
  // Keep a balcony-over-rooms setback when its balcony floor is unchanged.
  for(const end of ['front','back']){const was=project().shell.recess[end]?.startFloor;if(was&&s.recess[end]&&s.recess[end].balconyFloor===was&&was<=count)s.recess[end].startFloor=was;}
  s=resizeFootprint(s,{length:dValue(form,'length'),width:dValue(form,'width')});
  // Settings apply on every change, so skip commits that would not change the house.
  const before=project();if(JSON.stringify(s)===JSON.stringify(before.shell)&&Object.entries(r).every(([k,v])=>JSON.stringify(before.requirements[k]??(typeof v==='boolean'?false:undefined))===JSON.stringify(v)))return;
  const eligible=!axisTouched&&s.floorAxis===project().shell.floorAxis;edited(()=>session.configure(s,r),{auto:eligible});axisTouched=false;return;
 }
}
import * as footprintAPI from './footprint.mjs';
// New and example houses open already solved, so their first Undo step is the person's own edit.
function solvedNow(p){try{const r=autoBuild(p,catalog,joints,spanTables);solveResult={...r,inputSignature:builderSignature(r.project),signature:r.signature,stockCount:null};return r.project;}catch{return p;}}
function handleAction(name){
 if(name==='clear-selection'){selectObject(null);return;}
 if(name==='toast-undo'){hideToast();stepHistory(-1);return;}
 if(name==='redo-step'){hideToast();stepHistory(1);return;}
 if(name.startsWith('show-support:')){
  // Supports are re-solved after edits, so they are found by where they are, not by an old name.
  const key=name.slice(13),auto=project().shell.supportLayout.assemblies.filter(a=>a.id.startsWith('auto-')),a=auto.find(x=>supportKey(x)===key||x.id===key)??auto.find(x=>!x.id.startsWith('auto-ridge-'));
  hideToast();if(!a){announce('Those supports changed with the house.');return;}
  const lvl=builderSupportLevel(project(),a);if(inspection!=='house')chooseLevel('house');canvas.peek(lvl,[a.id],3200);selectObject({kind:'support',id:a.id,level:lvl},{focus:true});return;}
 if(name.startsWith('wall-add:')){const o=object();if(!o)return;const kind=name.slice(9),mid=[(o.a[0]+o.b[0])/2,(o.a[1]+o.b[1])/2];addAndSelect({type:'addOpening',level:selection.level??level,kind,point:mid});return;}
 if(name==='reset-locks'){const p=project(),commands=[{type:'setConstructionLocks',locks:{}}];for(const f of p.architecture.floors)for(const w of f.walls)if(w.locked&&w.source!=='exterior')commands.push({type:'setWall',level:f.level,id:w.id,patch:{locked:false}},{type:'setWall',level:f.level,id:w.id,patch:{construction:'framed',bearing:'nonbearing',segments:[]}});changedKeys=[];command({type:'batch',commands});toast('Every construction choice is automatic again.');return;}
 if(name==='toggle-builder'){setBuilderView(!builderView);return;}
 if(name==='plan-supports'){supportsPaused=false;solveAsStep=true;pendingSolve=null;scheduleSolve();renderHouse();return;}
 if(name==='beam-reach'){const o=object();if(!o)return;const lv=selection.level??level,reach=supportReach(project(),lv,o.axis,o.position,{start:o.start,end:o.end,except:o.id});if(!reach)return;
  // Run it wall to wall (or to the load-bearing wall carrying on along its line), then give it the fewest posts a beam within the headroom needs over the longer span.
  let trial;try{trial=applyBuilderCommand(project(),{type:'setSupport',level:lv,id:o.id,patch:{start:reach[0],end:reach[1],columns:o.columns.filter(c=>c.at>reach[0]&&c.at<reach[1])}});}catch(e){error(e);return;}
  const opts=beamOptions(trial,o.id,loadsFor(trial));let pick=opts?.options.find(x=>x.ok&&x.posts>=o.columns.length)??opts?.options.find(x=>x.ok);
  // Posts never stand on a stair.
  if(pick?.columns.length){const ext={...o,start:reach[0],end:reach[1]},ats=postsClearOfStairs(trial,ext,pick.columns.map(c=>c.at));if(ats.some((x,i)=>x!==pick.columns[i].at)){const moved=sizeForPosts(trial,o.id,loadsFor(trial),ats);if(moved?.ok)pick=moved;}}
  const patch={start:reach[0],end:reach[1],...(pick?{beam:{...pick.beam},columns:pick.columns.map((c,i)=>({id:o.id+'-'+(i+1),at:c.at,material:'glulam',width:c.width,depth:c.depth}))}:{columns:o.columns.filter(c=>c.at>reach[0]&&c.at<reach[1])})};
  // Reaching across must not take the beam over a stair: refused in words, with the nearest fix.
  {const after={...o,...patch},chk=beamStairCheck(applyBuilderCommand(project(),{type:'setSupport',level:lv,id:o.id,patch}),after,{base:project(),id:o.id,edited:true});
   if(chk){const f=chk.fixes[0];if(f){pendingStairFix={...f,message:chk.message};toast(chk.message,{undo:false,action:{name:'stair-beam-fix',label:f.label}});}else error(new Error(chk.message));return;}}
  editLabel='Ran the beam across the floor';command({type:'setSupport',level:lv,id:o.id,patch});
  toast('The beam now reaches across the floor'+(pick?' with '+(pick.posts?pick.posts+' post'+(pick.posts===1?'':'s'):'no posts'):'')+'.');return;}
 // One click on a stair-beam fix: the beam moves or stops where the stair keeps its headroom, in one Undo step.
 if(name==='stair-beam-fix'||name.startsWith('beam-stair-fix:')){let f=null;
  if(name==='stair-beam-fix'){f=pendingStairFix;pendingStairFix=null;}else{const o=object();if(!o)return;f=beamStairCheck(project(),o)?.fixes[Number(name.split(':')[1])]??null;}
  if(!f){error(new Error('That fix no longer fits; draw the beam again beside the stair.'));return;}
  editLabel=f.label;hideToast();command(f.command);setTool('select');selectObject({kind:'support',id:f.id,level:f.level});toast(f.label.replace(/^Move it/,'Moved the beam').replace(/^Stop it/,'Stopped the beam').replace(/^Draw it/,'Drew the beam')+'.');return;}
 if(name==='beam-to-wall'){const o=object();if(!o)return;const plan=beamWallPlan(project(),o.id);if(plan.reason){error(new Error(plan.reason));return;}
  editLabel='Made the beam a wall';
  if(command(plan.command)!==false){selection=null;canvas.setSelection(null);renderInspector();toast(plan.acrossStair?'Made the beam a wall. Over the stair it stays a beam, so the stair keeps its headroom.':'Made the beam a wall. Choose Open on the wall to bring the beam back.');}
  return;}
 if(name==='release-support'){const o=object();if(!o)return;editLabel='Let the app place the beam';command({type:'removeSupport',level:selection.level??level,id:o.id});selection=null;canvas.setSelection(null);renderInspector();return;}
 if(name==='add-garage-door'){const room=object(),w=room&&garageWallFor(room);if(!w)return;command({type:'addOpening',level:1,kind:'garage_door',point:[(w.a[0]+w.b[0])/2,(w.a[1]+w.b[1])/2]});return;}
 if(name==='open-package'){openPackage();return;}
 if(name==='close-package'){$('designPackage').hidden=true;return;}
 if(name==='print-package'){window.print();return;}
 if(name==='open-start'){openDrawer(null);openStart();return;}
 if(name==='start-over'){openDrawer(null);openStart();return;}
 if(name==='close-start'){$('startScreen').hidden=true;return;}
 if(name==='close-menu'){selectObject(null);return;}
 if(name==='summary-toggle'){summaryOpen=!summaryOpen;renderSummary();return;}
 if(name==='room-type'){hideContextMenu();roomTypeOpen=!roomTypeOpen;menuOpen=true;renderObjectMenu();return;}
 if(name==='rename-room'){hideContextMenu();menuOpen=true;renderObjectMenu();const f=$('objectMenu').querySelector('[data-rename]');f?.focus();f?.select();return;}
 if(name==='mode-done'){if(comparison){handleAction('cancel-compare');return;}setTool('select');return;}
 if(name==='gesture-help'){toggleGestures();return;}
 if(name==='more-details'){detailsOpen=true;renderInspector();return;}
 if(name==='split-wall'){command({type:'splitWall',level:selection.level??level,id:selection.id,t:.5});return;}
 if(name==='accept-solve'){if(pendingSolve)acceptSolve(pendingSolve);return;}
 if(name==='redo-construction'){keepSavedConstruction=false;solveResult=null;pendingSolve=null;scheduleSolve();openDrawer(null);toast('Working out the construction again…');return;}
 if(name==='release-wall'){const o=object();if(!o)return;const at={level:selection.level??level,id:o.id};command({type:'batch',commands:[{type:'setWall',...at,patch:{locked:false}},{type:'setWall',...at,patch:{construction:'framed',bearing:'nonbearing',segments:[]}}]});return;}
 if(name==='top'){canvas.setPreset('top');return;}
 if(name==='exact-entry'){exactOpen=true;setInspector(true);const form=$('inspectorBody').querySelector('[data-form=draw]');if(form){form.closest('details').open=true;form.scrollIntoView({block:'nearest'});form.elements.ax.focus();}return;}
 if(name==='open-review'){$('concerns')?.scrollIntoView({block:'nearest'});return;}
 if(name==='open-limits'){showLimits=true;renderResults();$('buildBody')?.querySelector('[data-engineering-assumptions]')?.scrollIntoView({block:'nearest'});return;}
 if(name==='inspect-house'){openDrawer(null);chooseLevel('house');return;}
 if(name==='cancel-compare'){cancelComparison();canvas.setTool(tool);sync({save:false,analyze:false});renderRecommendation();return;}
 if(name==='apply-proposal'){const p=comparison?.proposal??liveProposal;if(!p)throw Error('Choose a fix first.');edited(()=>session.applyProposal(p));canvas.setTool(tool);activity='Done: '+proposalTitle(p).replace(/^./,c=>c.toLowerCase());renderRecommendation();announce(activity);return;}
 if(name==='save-proposal'){const p=comparison?.proposal??liveProposal;if(!p||!isBuilderProposalCurrent(project(),p))throw Error('Choose a current fix first.');store.saveVariant(p.presentation?.title??p.title,p.project);activity='Saved “'+(p.presentation?.title??p.title)+'” as a version (File menu)';renderRecommendation();announce('Saved as a version; your house is unchanged.');return;}
 if(name==='fix-details'){const p=comparison?.proposal??liveProposal;if(!p)return;$('fixEvidence').hidden=!$('fixEvidence').hidden;$('fixEvidence').innerHTML='<div class="button-row"><strong>'+esc(p.presentation?.title??p.title)+'</strong>'+action('close-evidence','×','aria-label="Close suggestion details"')+'</div>'+proposalEvidence(p)+'<div class="button-row">'+action('save-proposal','Save it as a version')+'</div>';return;}
 if(name==='close-evidence'){$('fixEvidence').hidden=true;return;}
 if(name==='export'){download(fileName('.json'),serializeBuilderProject(project()));return;}
 if(name==='import'){openDrawer(null);$('importFile').click();return;}
 if(name==='download-quantities'){download('sterling-material-review.json',{project:project(),quantities:current().built.quantities,findings:findings(),...(priceData?{approximateCost:estimateBuilt(project(),current().built,priceData)}:{}),structuralApproval:false});return;}
 if(name==='download-csv'){const q=current().built.quantities,rows=[['Quantity','Value','Unit'],...stockOrder().map(g=>['Sterling '+g.sku+' ('+(layups[g.layup]??g.layup)+') '+g.width+' x '+g.length+' in',g.count,'panels']),['CLT pieces',q.clt.pieceCount,'count'],['CLT stock panels',q.clt.takeoffComplete?q.clt.stockCount:'UNAVAILABLE','count'],['CLT physical volume',q.clt.physicalVolumeIn3,'in3'],['Framed partition face area',q.framing.partitionAreaFt2,'ft2'],['Timber volume',q.timber.volumeIn3,'in3'],['Beams',q.timber.beamCount,'count'],['Posts',q.timber.postCount,'count'],['Structural approval',false,'']];download(fileName('-panel-order.csv'),rows.map(r=>r.join(',')).join('\n'),'text/csv');return;}
 if(name==='new'||name==='carriage'){openDrawer(null);startHouse(name==='new'?'blank':'carriage');return;}
 if(name==='hold-run'){if(!hold)return;const {command:c,holds}=hold,p=project(),rooms=holds.filter(h=>h.kind==='room').map(h=>describeHold(h,p).what.replace(/ keeps its size$/,''));clearHold();command(c,{release:holds});
  const done={delete:'Deleted',move:'Moved',resize:'Resized',split:'Split',change:'Changed'}[holdVerb(c)]??'Done';toast(done+(rooms.length?' · '+rooms.join(' and ')+' can resize now':''));return;}
 if(name==='hold-cancel'){clearHold();renderObjectMenu();return;}
 if(name==='delete'){if(!selection)throw Error('Select an object first.');if(selection.kind==='part')throw Error('Physical panels are inspected here; edit their building settings or owning assembly.');command({type:selection.kind==='support'?'removeSupport':'remove',level:selection.level??level,id:selection.id});return;}
}
document.addEventListener('submit',event=>{if(event.target.matches('[data-form]')){event.preventDefault();guard(()=>submitForm(event.target));}});
document.addEventListener('click',event=>guard(()=>{
 const row=event.target.closest('[data-locate-decision]');if(row&&session){const next=locateObject(row.dataset.locateDecision);if(next){setCategory('rooms');if(next.level&&next.level!==level)chooseLevel(String(next.level));selectObject(next,{focus:true});}return;}
 const b=event.target.closest('button');if(!b||!session)return;
 if(b.closest('#contextMenu'))setTimeout(hideContextMenu,0);else hideContextMenu();
 if(b.id==='viewsButton'){const open=$('viewsMenu').hidden;$('viewsMenu').hidden=!open;b.setAttribute('aria-expanded',String(open));return;}
 if(b.id==='noticeButton'){noticesOpen=!noticesOpen;renderNotices();return;}
 if(b.id==='historyButton'){toggleHistory();return;}
 if(b.id==='builderBadge'){setBuilderView(false);return;}
 if(b.dataset.history!==undefined){goToHistory(Number(b.dataset.history));return;}
 if(b.dataset.buildTab){buildTab=b.dataset.buildTab;renderHouse();renderRecommendation();return;}
 if(b.dataset.noticeFix){fixNotice(b.dataset.noticeFix);return;}
 if(b.dataset.noticeShow){const n=notices().find(x=>x.id===b.dataset.noticeShow);if(n)showNotice(n);return;}
 if(b.dataset.pulse){canvas.setEmphasis([b.dataset.pulse]);setTimeout(()=>{if(!hold)canvas?.setEmphasis([]);else canvas?.setEmphasis(hold.holds.filter(h=>h.id!==hold.id).map(h=>h.id));},2400);return;}
 if(b.dataset.openingStyle){const o=object();if(!o||openingStyle(o)===b.dataset.openingStyle)return;command({type:'setOpeningStyle',level:selection.level??level,id:selection.id,style:b.dataset.openingStyle});return;}
 if(b.dataset.openingKind){const o=object();if(!o||o.kind===b.dataset.openingKind)return;const k=b.dataset.openingKind,width=k==='garage_door'?Math.max(108,o.width):k==='double_door'?Math.max(60,Math.min(96,o.width)):Math.min(36,o.width);command({type:'setOpening',level:selection.level??level,id:selection.id,patch:{kind:k,width,...(k==='garage_door'?{height:84,sill:0}:o.kind==='garage_door'?{height:80}:{})}});return;}
 if(b.dataset.category){if(b.closest('#objectMenu'))selectObject(null);setCategory(b.dataset.category);return;}
 if(b.dataset.starter){startHouse(b.dataset.starter);return;}
 if(b.dataset.toggleKeep!==undefined){const o=object();if(o){updateObject('setRoom',{locked:!o.locked});announce(o.locked?'This room resizes with the house.':'This room keeps its size when the house is resized.');}hideContextMenu();return;}
 if(b.dataset.roomUse){const o=object();if(!o)return;roomTypeOpen=false;const use=b.dataset.roomUse,generic=/^Room \d+$/.test(o.name)||Object.values(roomUseNames).some(n=>o.name===n||o.name.startsWith(n+' '));const patch={use};if(generic){const taken=project().architecture.floors.flatMap(f=>f.rooms).filter(r=>r.use===use&&r.id!==o.id).length;patch.name=roomUseNames[use]+(taken?' '+(taken+1):'');}updateObject('setRoom',patch);return;}
 if(b.dataset.releasePin){const h=pinsOn(selection.kind,selection.level??level,selection.id)[Number(b.dataset.releasePin)];if(h)command(h.release);return;}
 if(b.dataset.unlockWall){const lvl=Number(b.dataset.level),id=b.dataset.unlockWall;command({type:'batch',commands:[{type:'setWall',level:lvl,id,patch:{locked:false}},{type:'setWall',level:lvl,id,patch:{construction:'framed',bearing:'nonbearing',segments:[]}}]});return;}
 if(b.dataset.openBoundary){command({type:'setOpenBoundary',level:selection.level??level,id:selection.id,open:b.dataset.openBoundary==='true'});return;}
 if(b.dataset.beamPosts){const o=object();if(!o)return;const opts=beamOptions(project(),o.id,loadsFor(project())),t=opts?.options.find(x=>x.posts===Number(b.dataset.beamPosts));if(!t)return;if(!t.ok){toast(t.reason);return;}if(!beamStairCheck(project(),o)&&beamStairConflict(project(),{...o,beam:{...o.beam,...t.beam}})){toast('A beam this deep would hang into the stair’s headroom.');return;}
  command({type:'setSupportPosts',level:selection.level??level,id:o.id,columns:t.columns,beam:t.beam});return;}
 if(b.dataset.beamFit){const o=object();if(!o)return;const fit=b.dataset.beamFit,opts=beamOptions(project(),o.id,loadsFor(project()),{fit}),t=opts?.options.find(x=>x.posts===o.columns.length)??opts?.options.find(x=>x.ok);
  if(!t?.ok){toast(t?.reason??'That fit doesn’t work for this beam.');return;}const at={level:selection.level??level,id:o.id};
  command({type:'batch',commands:[{type:'setSupport',...at,patch:{fit}},{type:'setSupportPosts',...at,columns:t.columns,beam:t.beam}]});return;}
 if(b.dataset.roofPost){guard(()=>roofPostChoice(b.dataset.roofPost));return;}
 if(b.dataset.beamConnector){const o=object();if(!o)return;command({type:'setSupport',level:selection.level??level,id:o.id,patch:{connector:b.dataset.beamConnector}});return;}
 if(b.dataset.wallSupport){const on=b.dataset.wallSupport==='on';editLabel=on?'Set a wall to hold up the floor above':'Let the app decide what the wall holds up';command({type:'setWall',level:selection.level??level,id:selection.id,patch:{support:on?true:null}});return;}
 if(b.dataset.wallLook){const o=object(),look=b.dataset.wallLook,at={level:selection.level??level,id:selection.id};if(!o)return;
  if(look==='open'){if(!o.open)command({type:'setOpenBoundary',...at,open:true});return;}
  if(!o.open&&wallFinish(o)===look)return;
  command({type:'batch',commands:[...(o.open?[{type:'setOpenBoundary',...at,open:false}]:[]),{type:'setWall',...at,patch:{finish:look}}]});return;}
 if(b.dataset.stair){const o=object();if(!o)return;const [key,raw]=b.dataset.stair.split(':'),lvl=selection.level;
  if(key==='shape'&&stairGeometry(project().shell,lvl,o).shape===raw)return;
  if(key==='straight-ceiling'){
   const shell=structuredClone(project().shell);shell.storyHeights[lvl-1]=Number(raw);const lowered=applyBuilderCommand(project(),{type:'setShell',shell});
   const st=getFloor(lowered,lvl).stairs.find(x=>x.id===o.id)??o,want=reshapedStair(lowered.shell,lvl,{...st,landingAt:undefined},{shape:'straight'});delete want.landingAt;
   const fit=fitStairNear(lowered,lvl,want,{radius:360})??autoPlaceStair(lowered,lvl,{width:st.width,keep:{shape:'straight'}});
   if(!fit){error(new Error('There is no room in the house for a straight stair.'));return;}
   editLabel='Lowered the ceiling for a straight stair';
   if(command({type:'batch',commands:[{type:'setShell',shell},{type:'setStair',level:lvl,id:o.id,patch:{point:fit.point,axis:fit.axis,dir:fit.dir,width:fit.width,shape:'straight',landingAt:null}}]})!==false)
    toast('Lowered the floor '+lvl+' ceiling to '+dim(Number(raw))+' so the stair goes straight up.');
   return;}
  const want=stairChange(o,lvl,key,key==='shape'?raw:Number(raw)),fit=fitStairNear(project(),lvl,want,{radius:360});
  // Turning, reversing, reshaping or widening slides the stair to the nearest spot where it fits, and says so.
  if(!fit){error(new Error(key==='width'?'There is no room nearby for a wider stair.':key==='shape'?'There is no room nearby for a stair that shape.':key==='landing'?'There is no room nearby with the landing there.':'There is no room nearby for the stair that way round.'));return;}
  command({type:'setStair',level:lvl,id:o.id,patch:{point:fit.point,axis:fit.axis,dir:fit.dir,width:fit.width,shape:fit.shape??null,landingAt:fit.landingAt??null}});
  if(fit!==want)toast('Moved the stair '+dim(Math.hypot(fit.point[0]-want.point[0],fit.point[1]-want.point[1]))+' so it clears the walls.');return;}
 if(b.dataset.addStair){const lvl=Number(b.dataset.addStair),placed=autoPlaceStair(project(),lvl);if(!placed){error(new Error('There is no clear spot for a stair on floor '+lvl+'. Make a hall or living space at least 3′ wide and 13′ long.'));return;}
  if(command({type:'addStair',level:lvl,...placed})!==false){chooseLevel(String(lvl));const st=getFloor(project(),lvl).stairs?.at(-1);if(st)selectObject({kind:'stair',id:st.id,level:lvl});}return;}
 if(b.dataset.openTop){setOpenTop(b.dataset.openTop);return;}
 if(b.dataset.floorMatch){matchFloor(Number(b.dataset.floorMatch));return;}
 if(b.dataset.showStair){const [lvl,id]=b.dataset.showStair.split(':');chooseLevel(lvl);selectObject({kind:'stair',id,level:Number(lvl)});return;}
 if(b.dataset.opening){const [key,value]=b.dataset.opening.split(':');command({type:'setOpening',level:selection.level??level,id:selection.id,patch:{[key]:['hinge','swing'].includes(key)?value:Number(value)}});return;}
 if(b.dataset.zoom){canvas.zoom(Number(b.dataset.zoom));return;}
 if(b.dataset.fit!==undefined){canvas.fit();return;}
 if(b.dataset.tool&&['orbit','pan'].includes(b.dataset.tool)&&tool===b.dataset.tool){setTool('select');return;}
 if(b.dataset.look){commitLook(b.dataset.look);return;}
 if(b.dataset.roofWing){pickRoofWing(b.dataset.roofWing);return;}
 if(b.dataset.set){if(b.dataset.set.startsWith('stories:')){setStories(Number(b.dataset.set.slice(8)));return;}commitDesign(tilePatch(b.dataset.set));return;}
 if(b.dataset.commit){const [key,value]=b.dataset.commit.split(':');commitDesign({[key]:Number(value)});return;}
 if(b.dataset.fix){const f=currentSolve()?.fixes?.[Number(b.dataset.fix)];if(f)commitDesign(f.patch);return;}
 if(b.dataset.edit){editExact(b);return;}
 if(b.dataset.expert){expertChoice(b.dataset.expert);return;}
 if(b.dataset.units){units=b.dataset.units;renderHouse();renderInspector();renderDrawer();return;}
 if(b.dataset.tool){if(comparison)handleAction('cancel-compare');setTool(b.dataset.tool);}
 if(b.dataset.preset){$('viewsMenu').hidden=true;$('viewsButton').setAttribute('aria-expanded','false');if(b.dataset.preset!=='top'&&inspection==='floor')chooseLevel('house');canvas.setPreset(b.dataset.preset);}
 if(b.dataset.level&&b.closest('#floorStack')){floorChip(b.dataset.level);return;}
 if(b.dataset.view){if(b.dataset.view==='house')chooseLevel('house');else showPlan();return;}
 if(b.dataset.drawer)openDrawer(drawer===b.dataset.drawer?null:b.dataset.drawer);
 if(b.dataset.select){if(comparison)cancelComparison();selectObject(locateObject(b.dataset.select));refreshSpatial();renderRecommendation();}
 if(b.dataset.concern){const next=locateObject(b.dataset.concern);if(next){openDrawer(null);canvas.focusSelection(next);showConcern({objectId:next.id,findingIds:findings().filter(f=>f.objectIds?.includes(next.id)).map(f=>f.id),selection:next});}}
 if(b.dataset.locate){const next=locateObject(b.dataset.locate);if(!next)throw Error('This review location is no longer in the current house.');if(next.kind==='part'&&inspection!=='house')setInspection('house');openDrawer(null);selectObject(next,{focus:true});announce('Located '+b.dataset.locate+' in the current house.');}
 if(b.dataset.action)handleAction(b.dataset.action);
 if(b.dataset.construction){const c=b.dataset.construction,at={level:selection.level??level,id:selection.id};command({type:'batch',commands:[...(object()?.locked?[{type:'setWall',...at,patch:{locked:false}}]:[]),{type:'setWall',...at,patch:{construction:c,bearing:c==='framed'?'nonbearing':'candidate'}},{type:'setWall',...at,patch:{locked:true}}]});}
 if(b.dataset.shape){applyShape(b.dataset.shape);return;}
 if(b.dataset.compare)startComparison(b.dataset.compare);
 if(b.dataset.compareView)showComparison(b.dataset.compareView);
 if(b.dataset.dismiss){attention.dismiss(b.dataset.dismiss);saveAttention();refreshSpatial();renderRecommendation();announce('Unchanged proposal dismissed. Its review concerns remain visible.');}
 if(b.dataset.snooze){attention.snooze(b.dataset.snooze);saveAttention();refreshSpatial();renderRecommendation();announce('Proposal quiet for five minutes. Its review concerns remain visible.');}
 if(b.dataset.askRestore){confirmRestore=b.dataset.askRestore;renderDrawer();return;}
 if(b.dataset.cancelRestore!==undefined){confirmRestore=null;renderDrawer();return;}
 if(b.dataset.restore){const v=store.listVariants().find(x=>x.id===b.dataset.restore);confirmRestore=null;openDrawer(null);selection=null;edited(()=>session.replace(store.restoreVariant(b.dataset.restore),{asSaved:true}),{label:'Opened “'+(v?.name??'a saved version')+'”'});toast('Opened “'+(v?.name??'the saved version')+'”');}
 if(b.dataset.exportVariant)download('sterling-alternative.json',serializeBuilderProject(store.restoreVariant(b.dataset.exportVariant)));
 if(b.dataset.removeVariant){store.removeVariant(b.dataset.removeVariant);try{localStorage.removeItem('sterling-thumb:'+b.dataset.removeVariant);}catch{}renderDrawer();}
}));
$('undo').onclick=()=>guard(()=>stepHistory(-1));$('redo').onclick=()=>guard(()=>stepHistory(1));
$('drawerClose').onclick=()=>openDrawer(null);$('errorClose').onclick=()=>{$('errorBanner').hidden=true;};
$('inspectorClose').onclick=()=>guard(()=>{if(exactOpen&&!navTools.includes(tool)){exactOpen=false;renderInspector();return;}if(!navTools.includes(tool))setTool('select');else{detailsOpen=false;selectObject(null);}});
$('lowerContext').onchange=()=>canvas?.setFloor(level,{lowerContext:$('lowerContext').checked});
$('panelsAbove').onchange=()=>canvas?.setPanelsAbove($('panelsAbove').checked);
for(const id of ['snapEnabled','snapGrid'])$(id).onchange=()=>canvas?.setSnap({enabled:$('snapEnabled').checked,grid:Number($('snapGrid').value)});
document.querySelector('[data-tool="column"]')?.addEventListener('dragstart',event=>{
 if(!session){event.preventDefault();return;}
 if(comparison)cancelComparison();
 if(inspection==='house')setInspection('floor',{fit:false});
 event.dataTransfer.setData('application/x-sterling-tool','column');event.dataTransfer.effectAllowed='copy';announce('Drag the column into the house. Invalid positions leave the model unchanged.');
});
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.dataset.slider){guard(()=>{try{commitDesign({[t.dataset.slider]:Number(t.value)});}finally{if(preview){endPreview();sync({save:false,analyze:false});}}});return;}
 if(t.dataset.openingPosition!==undefined){guard(()=>command({type:'setOpening',level:selection.level??level,id:selection.id,patch:{position:Number(t.value)}}));return;}
 if(t.dataset.roofPostShift!==undefined){guard(()=>roofPostChoice(t.value,t.dataset.roofPostShift));return;}
 if(t.dataset.postSlide!==undefined){guard(()=>{const o=object();if(!o)return;const ats=o.columns.map((c,i)=>i===Number(t.dataset.postSlide)?Number(t.value):c.at),r=sizeForPosts(project(),o.id,loadsFor(project()),ats);if(!r?.ok)throw Error(r?.reason??'The beam can’t span that far.');command({type:'setSupportPosts',level:selection.level??level,id:o.id,columns:r.columns,beam:r.beam});});return;}
 if(t.dataset.rename!==undefined){const kind=selection?.kind;if(kind==='room')updateObject('setRoom',{name:t.value.trim()||object().name});if(kind==='zone')updateObject('setZone',{name:t.value.trim()||object().name});return;}
 if(t.dataset.keep!==undefined){updateObject('setRoom',{locked:t.checked});announce(t.checked?'This room keeps its size when the house is resized.':'This room resizes with the house.');return;}
 if(t.dataset.load){guard(()=>{const loads={...project().shell.supportLayout.loads,[t.dataset.load]:t.value?Number(t.value):null};changedKeys=['loads'];edited(()=>session.configure({...copy(project().shell),supportLayout:{...copy(project().shell.supportLayout),loads}},{}),{auto:true});});return;}
 if(t.dataset.shellset){guard(()=>commitDesign({[t.dataset.shellset]:t.value}));return;}
 if(t.dataset.shellnum){guard(()=>{const raw=t.value.trim();if(t.dataset.shellnum==='splineThickness'&&!raw){commitDesign({splineThickness:null});return;}commitDesign({[t.dataset.shellnum]:parseInches(raw)});});return;}
 if(t.dataset.req){const r=project().requirements,patch={...r,[t.dataset.req]:t.type==='checkbox'?t.checked:Number(t.value)};guard(()=>edited(()=>session.configure(copy(project().shell),patch)));return;}
 // Room, column, zone and wall-role editors apply as soon as a value is committed. Deferring lets focus settle first.
 const form=t.closest?.('form[data-autosubmit]');
 if(form&&t.type!=='hidden')setTimeout(()=>guard(()=>submitForm(form)),0);
});
// Sliders reshape the model live; the value label follows the thumb.
document.addEventListener('input',e=>{
 const t=e.target;if(!t.dataset?.slider)return;
 const key=t.dataset.slider,value=Number(t.value),label=t.closest('.slider')?.querySelector('.slider-value');
 if(label)label.textContent=isPitchKey(key)?pitchText(value):dim(value);
 previewDesign({[key]:value});
});
document.addEventListener('pointerup',()=>{if(preview&&!document.activeElement?.matches?.('input[type=range]'))endPreview();});
// Hovering a picture tile shows its result on the model before it is picked; moving away puts the house back.
let tilePreviewTimer=0;
// The exterior look is display only, so a hover on a look tile or swatch redraws the 3D house with that choice: nothing is
// rebuilt or solved, and moving away puts the committed look back.
let lookPreviewTimer=0,lookPreviewing=false;
function previewLook(spec){
 try{const next=lookWith(lookOf(project()),spec);lookPreviewing=true;canvas.setProject({...project(),look:next},current().built);}catch{}
}
function restoreLook(){clearTimeout(lookPreviewTimer);if(!lookPreviewing)return;lookPreviewing=false;const st=current();canvas.setProject(st.project,st.built);}
// A look choice is one Undo step. It changes how the house looks and nothing else: the supports, and whether they are
// waiting in Rooms, stay exactly as they were.
function commitLook(spec){
 restoreLook();const before=lookOf(project()),after=lookWith(before,spec);if(JSON.stringify(before)===JSON.stringify(after))return;
 editLabel=describeLook(before,after);applyingSolve=true;
 try{edited(()=>session.command({type:'setLook',look:after}));}finally{applyingSolve=false;}
}
document.addEventListener('pointerover',e=>{const t=e.target.closest?.('[data-look]');if(!t||!session||t.getAttribute('aria-pressed')==='true'||e.buttons)return;clearTimeout(lookPreviewTimer);lookPreviewTimer=setTimeout(()=>previewLook(t.dataset.look),90);});
// Moving from one swatch to the next redraws once: the put-back waits a beat and the next hover cancels it.
document.addEventListener('pointerout',e=>{const t=e.target.closest?.('[data-look]');if(!t||t.contains(e.relatedTarget))return;clearTimeout(lookPreviewTimer);lookPreviewTimer=setTimeout(restoreLook,70);});
document.addEventListener('focusin',e=>{const t=e.target.closest?.('[data-look]');if(t&&session&&t.getAttribute('aria-pressed')!=='true'&&e.target.matches?.(':focus-visible'))previewLook(t.dataset.look);});
document.addEventListener('focusout',e=>{if(e.target.closest?.('[data-look]')){clearTimeout(lookPreviewTimer);lookPreviewTimer=setTimeout(restoreLook,70);}});
function restoreFromPreview(){restoreLook();if(!preview)return;endPreview();const st=current();canvas.setProject(st.project,st.built);canvas.setFloor(level,{lowerContext:$('lowerContext').checked});canvas.setSelection(selection);renderResults();}
document.addEventListener('pointerover',e=>{const t=e.target.closest?.('.tile[data-set]');if(!t||!session||t.dataset.set.startsWith('stories:')||t.getAttribute('aria-pressed')==='true'||e.buttons)return;clearTimeout(tilePreviewTimer);tilePreviewTimer=setTimeout(()=>{try{previewDesign(tilePatch(t.dataset.set));}catch{}},160);});
document.addEventListener('pointerout',e=>{const t=e.target.closest?.('.tile[data-set]');if(!t||t.contains(e.relatedTarget))return;clearTimeout(tilePreviewTimer);if(!document.activeElement?.matches?.('input[type=range]'))restoreFromPreview();});
function editExact(button){
 const key=button.dataset.edit,current=Number(button.closest('.slider').querySelector('input[type=range]').value);
 const field=document.createElement('input');field.className='slider-input';field.value=isPitchKey(key)?String(current):inputDim(current);field.setAttribute('aria-label','Exact value');
 button.replaceWith(field);field.focus();field.select();
 let done=false;const finish=apply=>{if(done)return;done=true;if(!apply){renderHouse();return;}guard(()=>{const v=isPitchKey(key)?Number(field.value):readDim(field.value);if(!Number.isFinite(v))throw Error('Enter a number');commitDesign({[key]:v});});renderHouse();};
 field.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();finish(true);}if(ev.key==='Escape'){ev.preventDefault();finish(false);}});
 field.addEventListener('blur',()=>finish(true));
}
function expertChoice(spec){
 const [key,value]=spec.split(':'),p=project(),locks={...(p.construction?.locks??{})};
 if(value==='auto')delete locks[key];else locks[key]=true;
 const commands=[{type:'setConstructionLocks',locks}];
 if(value!=='auto')commands.unshift({type:'setShell',shell:{...copy(p.shell),[key]:value}});
 changedKeys=[];command({type:'batch',commands});
}
// Close the File menu on any click outside it.
document.addEventListener('pointerdown',e=>{
 if(drawer&&!e.target.closest('#drawer,#fileMenu'))openDrawer(null);
 if(!$('viewsMenu').hidden&&!e.target.closest('.view-menu-wrap')){$('viewsMenu').hidden=true;$('viewsButton').setAttribute('aria-expanded','false');}
 if(!$('historyMenu').hidden&&!e.target.closest('#historyMenu,#historyButton')){$('historyMenu').hidden=true;$('historyButton').setAttribute('aria-expanded','false');}
 if(noticesOpen&&!e.target.closest('#noticePill')){noticesOpen=false;renderNotices();}
 if(!$('contextMenu').hidden&&!e.target.closest('#contextMenu'))hideContextMenu();
},true);
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches?.('form[data-autosubmit] input:not([type=checkbox]):not([type=radio])')){e.preventDefault();const form=e.target.form;guard(()=>submitForm(form));}});
$('importFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{if(file.size>10_000_000)throw Error('Choose a house JSON file under 10 MB.');const p=parseBuilderProject(await file.text());selection=null;keepSavedConstruction=true;edited(()=>session.replace(p,{asSaved:true}));canvas.fit();announce('Imported house');}catch(err){error(err,'Import could not be completed');}finally{e.target.value='';}
};
document.addEventListener('keydown',e=>{
 if(e.target.closest?.('input,select,textarea,[contenteditable]')){if(e.key==='Escape'){if(e.target.closest('#objectMenu')){e.target.blur();selectObject(null);return;}if(e.target.closest('.side-panel,#drawer'))e.target.blur();}return;}
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();guard(()=>stepHistory(e.shiftKey?1:-1));return;}
 if(e.key==='Enter'&&['room','wall','column','zone'].includes(tool)){e.preventDefault();handleAction('exact-entry');return;}
 if(e.key==='Escape'){if(!$('contextMenu').hidden){hideContextMenu();return;}if(!$('gestureHelp').hidden){toggleGestures(false);return;}if(!$('viewsMenu').hidden||!$('historyMenu').hidden||noticesOpen){$('viewsMenu').hidden=true;$('historyMenu').hidden=true;noticesOpen=false;renderNotices();return;}if(hold){clearHold();renderObjectMenu();return;}if(!$('designPackage').hidden){$('designPackage').hidden=true;return;}if(!$('startScreen').hidden&&session){$('startScreen').hidden=true;return;}if(drawer){openDrawer(null);return;}if(comparison){handleAction('cancel-compare');return;}if(!$('errorBanner').hidden){$('errorBanner').hidden=true;return;}if(selection){selectObject(null);return;}if(!navTools.includes(tool)){setTool('select');return;}return;}
 if(!$('designPackage').hidden||!$('startScreen').hidden)return;
 if((e.key==='Delete'||e.key==='Backspace')&&selection&&!['part','exterior'].includes(selection.kind)&&!(selection.kind==='support'&&!builderView)){e.preventDefault();guard(()=>handleAction('delete'));return;}
 if(e.key==='?'){toggleGestures();return;}
 if(e.key.toLowerCase()==='t'&&!e.metaKey&&!e.ctrlKey){if(comparison)handleAction('cancel-compare');if(inspection==='floor')chooseLevel('house');else showPlan();return;}
 const keys={v:'select',r:'room',w:'wall',b:'beam',s:'stair',...(builderView?{k:'zone'}:{}),o:'orbit',h:'pan',d:'door',g:'garage_door',n:'window'};
 if(['+','='].includes(e.key)){canvas.zoom(1.25);return;}if(e.key==='-'){canvas.zoom(.8);return;}if(e.key.toLowerCase()==='f'&&!e.metaKey&&!e.ctrlKey){canvas.fit();return;}
 if(keys[e.key.toLowerCase()]&&!e.metaKey&&!e.ctrlKey){e.preventDefault();if(comparison)handleAction('cancel-compare');setTool(keys[e.key.toLowerCase()]);}
});
async function init(){
 [catalog,joints,spanTables]=await Promise.all([fetch('/data/panels.json').then(r=>{if(!r.ok)throw Error('Panel catalog is unavailable');return r.json();}).then(v=>v.records),fetch('/visualizer/joints.json').then(r=>{if(!r.ok)throw Error('Joint source data is unavailable');return r.json();}),fetch('/data/span_tables.json').then(r=>{if(!r.ok)throw Error('Span tables are unavailable');return r.json();})]);
 priceData=await fetch('/data/pricing-approx.json').then(r=>r.ok?r.json():null).then(d=>d?priceTable(d):null).catch(()=>null);
 let recovery;
 try{store=createBuilderStore();recovery=store.load();if(recovery.status==='unavailable')throw Error(recovery.message);}
 catch(e){storageAvailable=false;const memory=new Map();store=createBuilderStore({storage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)}});recovery=store.load();error(e,'Local saving unavailable');}
 attention=createRecommendationSession({state:recovery.attention});
 // A fresh or restored house opens with its construction already worked out.
 session=createBuilderSession(solvedNow(recovery.project??createBuilderProject()),catalog,joints);
 canvas=await createBuilderCanvas($('builderCanvas'),{
  onRoofWing:id=>pickRoofWing(id),
  onSelect:next=>{if(comparison)cancelComparison();if(next?.id!==hold?.id)clearHold();selection=next;menuOpen=Boolean(next);detailsOpen=false;const canvasLevel=canvas.getState().level;if(level!==canvasLevel){level=canvasLevel;renderLevelTabs();}renderInspector();updateViewLabel();focusedIds=next?[next.id]:[];refreshSpatial();renderRecommendation();ensureFocusedAnalysis();},
  onFinding:showConcern,
  onCommand:c=>guard(()=>addAndSelect(c)),
  onError:e=>{const p=canvas?.getState().preview,raw=e.message??String(e);if(p?.valid===false&&p.message===raw){$('errorBanner').hidden=true;$('previewStatus').hidden=true;
   // A beam refused over a stair: the receipt says why and offers the fix in one click.
   if(p.stairFix){pendingStairFix=p.stairFix;toast(p.stairFix.message,{undo:false,action:{name:'stair-beam-fix',label:p.stairFix.label}});return;}
   announce(humanFailure(raw));return;}error(e);},
  onPreview:p=>{$('previewStatus').hidden=!p||p.valid===false;$('previewStatus').classList.toggle('invalid',p?.valid===false);if(p)$('previewStatus').textContent=p.valid?(p.dimensions?.areaFt2?num(p.dimensions.areaFt2)+' ft² · release to place':'Release to apply · Escape cancels'):p.message;},
  onViewChange:()=>{updateViewLabel();positionObjectMenu();}
 });
 const resizeObserver=new ResizeObserver(scheduleViewport);for(const node of [$('builderCanvas'),$('inspector'),$('drawer'),$('summaryCard'),document.querySelector('.builder-workspace')])resizeObserver.observe(node);
 window.addEventListener('resize',()=>{renderRecommendation();scheduleViewport();});document.addEventListener('visibilitychange',()=>{if(!document.hidden){renderRecommendation();scheduleViewport();}});
 document.body.classList.toggle('builder-view',builderView);$('builderBadge').hidden=!builderView;canvas.setAudience(builderView?'builder':'home');
 sync({save:false});canvas.setInspection(inspection);canvas.fit();setTool('select');setCategory('size');renderLevelTabs();updateViewLabel();$('loading').hidden=true;requestSweeps();revealNewSupports(project());
 $('saveStatus').textContent=storageAvailable?'✓ Saved':'Not saved · download to keep';
 // A first visit starts from a complete starter house rather than an empty box.
 if(!recovery.project)openStart();
 if(['invalid','recovered'].includes(recovery.status))error(recovery.message,'Draft recovery');
 renderRecommendation();
}
let rightDown=null;
$('builderCanvas').addEventListener('pointerdown',e=>{if(e.button===2)rightDown=[e.clientX,e.clientY];},true);
$('canvasStage').addEventListener('contextmenu',e=>{
 if(!session||!e.target.closest('canvas,.builder-canvas-overlay'))return;e.preventDefault();
 if(rightDown&&Math.hypot(e.clientX-rightDown[0],e.clientY-rightDown[1])>4)return;
 if(!navTools.includes(tool))return;
 const hit=canvas.pickAt(e.clientX,e.clientY);if(!hit?.id||hit.kind==='findingGroup'||hit.handle)return;
 if(selection?.id!==hit.id)selectObject({kind:hit.kind,id:hit.id,level:hit.level});guard(()=>showContextMenu(e.clientX,e.clientY));
});
$('builderCanvas').addEventListener('pointerdown',e=>{lastPointer=[e.clientX,e.clientY];if(e.button!==0||['orbit','pan'].includes(tool))lastCameraMove=Date.now();},true);
$('builderCanvas').addEventListener('wheel',()=>{lastCameraMove=Date.now();},{passive:true,capture:true});
// Orbiting with a plain left-drag in Select also counts as moving the camera.
$('builderCanvas').addEventListener('pointermove',e=>{if(e.buttons&&tool==='select'&&inspection==='house')lastCameraMove=Date.now();},true);
// The house name is a per-browser label used for downloads and saved versions.
try{$('houseName').value=localStorage.getItem('sterling-house-name')||'Untitled house';}catch{}
$('houseName').addEventListener('change',()=>{const v=$('houseName').value.trim()||'Untitled house';$('houseName').value=v;try{localStorage.setItem('sterling-house-name',v);}catch{}announce('Renamed to '+v);});
$('houseName').addEventListener('keydown',e=>{if(e.key==='Enter')e.target.blur();});
const fileName=suffix=>($('houseName').value.trim()||'sterling-house').replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').toLowerCase()+suffix;
init().catch(e=>{error(e,'Could not open the house');$('loading').innerHTML='<strong>House could not be opened</strong><p>'+esc(e.message)+'</p><button onclick="location.reload()">Try again</button>';});
window.addEventListener('pagehide',()=>{clearTimeout(errorTimer);clearTimeout(analysisTimer);clearTimeout(attentionTimer);cancelAnimationFrame(viewportFrame);worker?.terminate();canvas?.dispose();});
