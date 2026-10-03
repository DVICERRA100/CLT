import {createBuilderProject,getFloor,getFloorSupports,builderSupportLevel,polygonAreaFt2,parseBuilderProject,serializeBuilderProject,builderSignature,applyBuilderCommand} from './builder-model.mjs';
import {createBuilderSession} from './builder-session.mjs';
import {createBuilderCanvas} from './builder-canvas.mjs';
import {createBuilderStore} from './builder-store.mjs';
import {createRecommendationSession,compareBuilderProjects,isBuilderProposalCurrent,selectBuilderAutoCorrection} from './builder-assist.mjs';
import {formatArchitectural,formatArchitecturalInput,parseArchitectural,parseInches} from './units.mjs';
import {resizeFootprint,footprintPreset,effectiveEnclosure,enclosureEdges,setEnclosureWallLength,addFootprintStep} from './footprint.mjs';
import {defaults} from './model.mjs';
import {conciseBuilderFeedback} from './builder-feedback.mjs';

const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const copy=value=>structuredClone(value),num=(n,d=1)=>Number.isFinite(n)?n.toLocaleString(undefined,{maximumFractionDigits:d}):'Unavailable';
const types={framed:'Framed partition',clt:'CLT wall',beam_posts:'Beam + posts',beam_clt:'Beam + CLT ends',mixed:'Mixed construction'};
const toolHelp={select:'Select and drag a wall · endpoint handles stretch · right drag pans',room:'Drag two corners to draw a room · Escape cancels',wall:'Drag to draw a straight wall · Alt overrides snap',column:'Click to place a column · select it to move',zone:'Drag two corners to reserve a keep-open area',orbit:'Drag to orbit · right drag pans · scroll to zoom'};
let catalog,joints,session,canvas,store,storageAvailable=true,selection=null,level=1,tool='select',units='feet',drawer=null;
let worker=null,analysisTimer=null,attentionTimer=null,analysisId=0,analysis=null,analysisBusy=false,analysisError='',comparison=null,comparisonView='baseline',inspection='floor';
let attention=createRecommendationSession(),suggestion=null,suggestionKey='',viewportFrame=0,viewportKey='';
let liveProposal=null,recentEdit=null,pendingCorrection=null,automaticLayout=true,activity='',axisTouched=false,concernIds=[],focusedIds=[],requestedContextKey='',errorTimer=null,showLimits=false,stockRepair=null;
const current=()=>session.getState(),project=()=>current().project,floor=()=>getFloor(project(),level);
const dim=n=>formatArchitectural(n,{precision:2});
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
function error(e,title='That edit could not be applied'){clearTimeout(errorTimer);const raw=e.message??String(e);$('errorTitle').textContent=title;$('errorText').textContent=humanFailure(raw);$('errorOriginal').textContent=raw;$('errorDetails').open=false;$('errorBanner').hidden=false;announce($('errorText').textContent);if(title==='That edit could not be applied')errorTimer=setTimeout(()=>{if(!$('errorDetails').open)$('errorBanner').hidden=true;},7000);}
function guard(fn){try{return fn();}catch(e){error(e);}}
const plain=value=>String(value??'').replaceAll('NOT_EVALUATED','Engineering review needed').replaceAll('UNASSIGNED','No stock assigned').replaceAll('generic_timber','generic timber').replaceAll('down_slope','Down the roof slope').replaceAll('roof_profile','Along the roof profile');
const partNames={wall:'Wall panel',gable:'Gable panel',roof:'Roof panel',floor:'Floor panel',balcony:'Balcony panel',bearing_wall:'CLT bearing wall',beam:'Beam',column:'Post',spline:'Plywood spline',guard:'Balcony guard requirement'};
function partObject(id){const b=current().built;return b.model.pieces.find(p=>p.id===id)??b.model.supports?.members.find(p=>p.id===id)??b.solids.parts.find(p=>p.id===id||p.pieceId===id)??b.solids.outlines?.find(p=>p.id===id)??b.model.seams?.find(p=>p.id===id)??b.model.partitionConnections?.find(p=>p.id===id)??null;}
function object(){
 if(!selection)return null;
 if(selection.kind==='support')return project().shell.supportLayout.assemblies.find(o=>o.id===selection.id)??null;
 if(selection.kind==='part')return partObject(selection.id);
 const k={wall:'walls',exterior:'walls',room:'rooms',column:'columns',zone:'zones'}[selection.kind];return project().architecture.floors.find(f=>f.level===(selection.level??level))?.[k]?.find(o=>o.id===selection.id)??null;
}
function setInspector(open){document.body.classList.toggle('no-inspector',!open);document.querySelector('.builder-workspace').classList.toggle('inspector-explicit',open);$('inspectorToggle').setAttribute('aria-expanded',String(open));if(session)renderRecommendation();scheduleViewport();}
function selectObject(next,{focus=false}={}){
 selection=next;if(next&&next.kind!=='part'&&next.level!==level){level=next.level;canvas.setFloor(level,{lowerContext:$('lowerContext').checked});$('floorSelect').value=String(level);}
 if(focus)canvas.focusSelection(next);else canvas.setSelection(next);
 renderInspector();if(next)setInspector(true);updateViewLabel();focusedIds=next?[next.id]:[];refreshSpatial();renderRecommendation();ensureFocusedAnalysis();
}
function locateObject(id){
 for(const f of project().architecture.floors)for(const [kind,key] of [['wall','walls'],['room','rooms'],['column','columns'],['zone','zones']]){const o=f[key].find(o=>o.id===id);if(o)return {kind:kind==='wall'&&o.source==='exterior'?'exterior':kind,id,level:f.level};}
 const support=project().shell.supportLayout.assemblies.find(o=>o.id===id);if(support)return {kind:'support',id,level:builderSupportLevel(project(),support)};
 const p=partObject(id);if(p)return {kind:'part',id,level:p.floorLevel??(p.ownerStoryIndex??p.storyIndex??0)+1};return null;
}
function updateViewLabel(){if(!canvas)return;const v=canvas.getState();$('viewLabel').textContent=(inspection==='house'?'Whole house · editing Floor '+level:'Floor '+level+' cutaway')+' · '+(v.preset==='top'?'plan view':v.preset==='iso'?'angled view':v.preset+' view');}
function setInspection(next,{fit=true}={}){const changed=inspection!==next;inspection=next;canvas.setInspection(next);if(changed&&fit)canvas.fit();document.querySelectorAll('[data-inspection]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.inspection===next)));updateViewLabel();renderInspector();}
function scheduleViewport(){if(!viewportFrame)viewportFrame=requestAnimationFrame(updateViewport);}
function updateViewport(){
 viewportFrame=0;if(!canvas)return;
 const c=$('builderCanvas').getBoundingClientRect(),palette=document.querySelector('.tool-palette').getBoundingClientRect();
 let left=Math.max(0,palette.right-c.left+18),right=c.right;
 for(const panel of [$('inspector'),$('drawer')]){if(panel.hidden||getComputedStyle(panel).display==='none')continue;const p=panel.getBoundingClientRect();if(p.left<c.right&&p.right>c.left&&p.bottom>c.top&&p.top<c.bottom)right=Math.min(right,p.left-12);}
 const rect={left,top:0,width:Math.max(80,right-c.left-left),height:c.height},key=[c.width,c.height,...Object.values(rect)].map(v=>Math.round(v)).join(':');
 if(key!==viewportKey){viewportKey=key;canvas.setUsableViewport(rect,{fit:true});}
}
function saveDraft(){
 try{store.saveDraft(project());$('saveStatus').textContent=storageAvailable?'Saved on this computer':'Memory only · export to keep';}
 catch(e){$('saveStatus').textContent='Not saved · export to keep';error(e,'Local saving unavailable');}
}
function cancelComparison(){$('fixEvidence').hidden=true;comparison=null;comparisonView='baseline';canvas.setProject(current().project,current().built);canvas.setComparison(null);canvas.setFindings(findings(),{affectedIds:liveProposal?.affectedIds??[]});canvas.setTool(tool);$('canvasHelp').textContent=toolHelp[tool];$('comparisonBadge').hidden=true;renderRecommendation();}
function sync({save=true,analyze=true}={}){
 const s=current();level=Math.min(level,s.project.architecture.floors.length);
 canvas.setProject(s.project,s.built);canvas.setFloor(level,{lowerContext:$('lowerContext').checked});
 if(selection&&!object())selection=null;
 canvas.setSelection(selection);
 $('floorSelect').innerHTML=s.project.architecture.floors.map(f=>'<option value="'+f.level+'"'+(f.level===level?' selected':'')+'>Floor '+f.level+'</option>').join('');
 $('undo').disabled=!s.canUndo;$('redo').disabled=!s.canRedo;
 $('sizeLabel').textContent=dim(s.project.shell.length)+' × '+dim(s.project.shell.width)+' · '+num(polygonAreaFt2(effectiveEnclosure(s.project.shell)))+' ft²';
 updateViewLabel();renderInspector();renderDrawer();renderReviewCount();refreshSpatial();if(save)saveDraft();if(analyze)scheduleAnalysis();
}
function edited(operation,{auto=false}={}){
 $('fixEvidence').hidden=true;
 const before=project(),beforeRevision=current().revision;operation();cancelComparison();$('errorBanner').hidden=true;
 const state=current();pendingCorrection=null;activity='';concernIds=[];
 if(auto&&state.revision!==beforeRevision){
  const changed=[];for(const f of state.project.architecture.floors){const old=before.architecture.floors.find(x=>x.level===f.level);for(const key of ['walls','rooms','columns','zones'])for(const o of f[key])if(JSON.stringify(o)!==JSON.stringify(old?.[key]?.find(x=>x.id===o.id)))changed.push(o.id);}
  recentEdit={ids:changed,level,signature:builderSignature(state.project)};focusedIds=changed;requestedContextKey='';
  if(automaticLayout&&state.autoCorrectionTransaction)pendingCorrection={signature:builderSignature(state.project),revision:state.revision,transaction:state.autoCorrectionTransaction};
 }else{recentEdit=null;focusedIds=[];requestedContextKey='';}
 sync();
}
function command(c){edited(()=>session.command(c),{auto:true});}
function updateObject(type,patch){
 const o=object(),changed=Object.fromEntries(Object.entries(patch).filter(([k,v])=>JSON.stringify(o[k])!==JSON.stringify(v))),commands=[];
 const ownerLevel=selection?.level??level;
 if(o.locked&&changed.locked===false){commands.push({type,level:ownerLevel,id:o.id,patch:{locked:false}});delete changed.locked;}
 if(Object.keys(changed).length)commands.push({type,level:ownerLevel,id:o.id,patch:changed});
 if(commands.length)command({type:'batch',commands});
}
function setTool(next){
 if(!['select','orbit'].includes(next)){selection=null;concernIds=[];focusedIds=[];recentEdit=null;canvas.setSelection(null);$('fixEvidence').hidden=true;refreshSpatial();renderRecommendation();}
 if(!['select','orbit'].includes(next)&&inspection==='house')setInspection('floor');
 tool=next;canvas.setTool(next);document.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===next)));
 $('canvasHelp').textContent=toolHelp[next];$('exactEntry').hidden=!['room','wall','column','zone'].includes(next);
 renderInspector();
}
function drawForm(){
 const name={room:'Room',wall:'Wall',column:'Column',zone:'Keep-open area'}[tool];
 if(!name)return '';
 return '<section class="inspector-section"><h3>'+name+' tool</h3><details><summary>Enter exact coordinates</summary><form data-form="draw"><div class="field-grid">'+field('ax','Start X',24)+field('ay','Start Y',24)+(tool==='column'?'':field('bx','End X',120)+field('by','End Y',tool==='wall'?24:120))+'</div>'+(['room','zone'].includes(tool)?input('name','Name',name):'')+unitHelp()+submit('Add '+name.toLowerCase())+'</form></details></section>';
}
const supportName=o=>o.kind==='bearing_wall'?'Retained CLT bearing wall':'Retained beam + posts';
const supportMaterials={glulam:'Conceptual glulam',generic_timber:'Generic timber assumption'};
const layups={TL300S:'3-ply · 4.125 in',TL500S:'5-ply · 6.875 in',TL700S:'7-ply · 9.625 in'};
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
 let html='<section class="inspector-section" data-part-details><h3>'+esc(partNames[o.application]??(details.seam?'Panel seam':'Physical piece'))+'</h3><dl class="piece-facts">';
 if(piece){html+=fact('Blank before shaping',safeDim(piece.cutWidth)+' × '+safeDim(piece.cutLength))+fact('CLT thickness',safeDim(piece.thickness))+fact('Panel direction',plain(piece.strongAxis??'See panel geometry'))+fact('Stock panel',stock?stock.id+' · '+piece.sku+' · '+dim(stock.width)+' × '+dim(stock.length):'No sourced stock assigned')+fact('Covered surface',num(piece.area/144)+' ft²');if(Number.isFinite(piece.panelClearSpanIn))html+=fact('Geometric clear span',dim(piece.panelClearSpanIn));}
 if(part)html+=fact('Physical volume',Number.isFinite(part.volumeIn3)?num(part.volumeIn3/1728,3)+' ft³':'Unknown');
 if(details.seam)html+=fact('Participating panels',(details.seam.participantIds??[details.seam.pieceA,details.seam.pieceB]).filter(Boolean).join(', '));
 html+=fact('Engineering status','Engineering review needed')+'</dl>';
 if(o.application==='guard')html+='<p class="field-help">This outline marks the exposed balcony edge at floor level. Guard height, material, attachment, hardware and volume are unknown. No access opening is generated.</p>';
 if(piece?.application==='balcony')html+='<p class="field-help">Balcony weather exposure, supports, waterproofing, drainage, guards and access need design. Panel-edge sources do not approve exposed balcony use.</p>';
 html+='<h3 class="section-label">Panel edges & joints</h3><p class="field-help">'+esc(rule?.label??'Panel edge joint')+' · '+esc(rule?.machining??'Connection geometry unresolved.')+'</p>';
 if(piece)html+='<p class="field-help">'+((piece.operations??[]).length?(piece.operations??[]).map(op=>esc(op.kind==='half_lap'?'Half-depth lap':'Edge recess')+' · '+safeDim(op.end-op.start)+' wide').join('<br>'):'No machined edge cuts on this panel.')+'</p>';
 html+='<p class="field-help">'+seams.length+' related panel seams · '+connections.length+' related interface connections. Geometric contacts do not establish strength or a complete load path.</p>';
 if(seams.length)html+='<div class="object-list">'+seams.map(s=>'<button data-locate="'+esc(s.id)+'">Inspect seam '+esc(s.id)+'</button>').join('')+'</div>';
 if(connections.length)html+='<details><summary>Actual interface details</summary>'+connections.map(c=>'<p class="field-help">'+esc(plain(c.interpretation??c.message??c.description??'Interface '+c.id+' requires connection design.'))+'</p>').join('')+'</details>';
 html+='<details><summary>Catalog & joint sources</summary>'+provenanceHTML([...(record?.provenance??[]),...(rule?.provenance??[])])+'<p class="field-help">Blank dimensions describe cutting stock. Stock fit does not approve spans, member sizes, fasteners or fabrication.</p></details></section>';
 return html;
}
function renderInspector(){
 if(!session)return;const o=object(),kind=selection?.kind;
 const roomNames=o?.roomIds?.map(id=>project().architecture.floors.find(f=>f.level===(selection?.level??level))?.rooms.find(r=>r.id===id)?.name).filter(Boolean)??[];
 $('inspectorTitle').textContent=!['select','orbit'].includes(tool)?({room:'Room',wall:'Wall',column:'Column',zone:'Keep-open area'}[tool]+' tool'):o?(roomNames.length>1?'Shared wall':kind==='support'?supportName(o):kind==='part'?(partNames[o.application]??'Physical piece'):o.name??(kind==='column'?'Column':types[o.construction])):'Build in the model';
 let html=drawForm();if(roomNames.length)html+='<p class="selection-context">'+roomNames.map(esc).join(' ↔ ')+'</p>';
 if(o){
  html+='<div class="object-metadata"><span class="tag">'+(kind==='part'?'Physical model':'Floor '+(selection.level??level))+'</span>'+((kind==='wall'||kind==='exterior')?'<strong class="selection-dimension">'+dim(Math.hypot(o.b[0]-o.a[0],o.b[1]-o.a[1]))+'</strong>':'')+'</div>';
  if(kind==='wall'||kind==='exterior'){
   html+='<section class="inspector-section"><h3>Wall construction</h3><div class="construction-options">'+Object.entries(types).map(([value,label])=>'<button data-construction="'+value+'" aria-pressed="'+(o.construction===value)+'"><span class="construction-dot color-'+value+'"></span>'+label+'</button>').join('')+'</div><form data-form="wall"><div class="field-stack">'+select('bearing','Support role',{nonbearing:'Nonbearing',candidate:'Support candidate'},o.bearing)+checkbox('locked','Lock this boundary',o.locked)+'</div>'+submit('Set role / lock')+'</form></section>';
   if(o.construction==='mixed')html+='<section class="inspector-section"><h3>Mixed boundary</h3><form data-form="mixed">'+o.segments.map((s,i)=>'<div class="mixed-segment">'+input('end'+i,'End of segment '+(i+1)+' (%)',s.t1*100,'type="number" min="1" max="100" step="any"')+select('construction'+i,'Construction',Object.fromEntries(Object.entries(types).filter(([k])=>k!=='mixed')),s.construction)+'</div>').join('')+'<p class="field-help">Segments run from endpoint A to B. The final segment must end at 100%.</p>'+submit('Apply segments')+'</form></section>';
   const len=Math.hypot(o.b[0]-o.a[0],o.b[1]-o.a[1]);
   html+='<details class="inspector-section" data-exact-geometry><summary>Move, resize & split</summary><p class="field-help">A: '+dim(o.a[0])+', '+dim(o.a[1])+'<br>B: '+dim(o.b[0])+', '+dim(o.b[1])+'</p>';
   if(kind==='exterior'){
    const edge=enclosureEdges(project().shell).find(e=>e.id===o.exteriorId);
    html+='<p class="field-help">Full exterior edge · '+dim(edge.length)+'</p>';
    html+='<form data-form="exterior"><div class="field-stack">'+field('offset','Full edge: push inward (+) / outward (−)',0)+field('length','Full exterior edge length',edge.length)+'</div>'+unitHelp()+submit('Move / resize full edge')+'</form>';
    if(footprintAPI.footprintEdges(project().shell).some(raw=>raw.id===edge.id&&JSON.stringify(raw.start)===JSON.stringify(edge.start)&&JSON.stringify(raw.end)===JSON.stringify(edge.end)))html+='<details><summary>Add a step to the full exterior edge</summary><form data-form="step"><div class="field-stack">'+field('start','Start from full edge origin',edge.length*.25)+field('length','Step length',edge.length*.5)+field('depth','Inward depth',24)+'</div>'+submit('Add step')+'</form></details>';
   }else{
    html+='<form data-form="moveWall"><div class="field-grid">'+field('dx','Move X',0)+field('dy','Move Y',0)+'</div>'+unitHelp()+submit('Move wall')+'</form><form data-form="stretch"><div class="field-stack">'+select('end','Endpoint',{a:'A',b:'B'},'b')+field('position','Position along '+(o.a[1]===o.b[1]?'X':'Y'),o.a[1]===o.b[1]?o.b[0]:o.b[1])+'</div>'+submit('Stretch endpoint')+'</form>';
   }
   html+='<form data-form="split">'+input('split','Split at (%)',50,'type="number" min="1" max="99" step="any"')+submit('Split wall')+'</form></details>';
  }else if(kind==='support'){
   html+=supportHTML(o);
  }else if(kind==='part'){
   html+=physicalHTML(o);
  }else if(kind==='room'){
   html+='<section class="inspector-section"><p class="lead-note">'+num(polygonAreaFt2(o.polygon))+' ft² enclosed area</p><form data-form="room"><div class="field-stack">'+input('name','Room name',o.name)+input('minimum','Minimum area (ft²)',o.minAreaFt2,'type="number" min="0" step="any"')+checkbox('locked','Lock room and its boundaries',o.locked)+'</div>'+submit()+'</form></section>';
  }else if(kind==='column'){
   html+='<section class="inspector-section"><form data-form="column"><div class="field-grid">'+field('x','Position X',o.point[0])+field('y','Position Y',o.point[1])+input('width','Width (in)',o.width)+input('depth','Depth (in)',o.depth)+'</div>'+checkbox('locked','Lock column',o.locked)+unitHelp()+submit()+'</form></section>';
  }else if(kind==='zone'){
   html+='<section class="inspector-section"><p class="lead-note">'+num(polygonAreaFt2(o.polygon))+' ft² reserved</p><form data-form="zone"><div class="field-stack">'+input('name','Area name',o.name)+input('headroom','Minimum headroom (blank blocks all members)',o.minHeadroomIn===null?'':inputDim(o.minHeadroomIn))+checkbox('locked','Lock keep-open area',o.locked)+'</div>'+unitHelp()+submit()+'</form></section>';
  }
  html+='<div class="button-row">'+action('clear-selection','Clear selection')+(kind==='part'?'':action('delete','Delete selected','class="danger"'))+'</div>';
  html+='<details data-object-detail><summary>Source & construction details</summary><p class="object-id">'+esc(o.id)+'</p><p class="field-help">Concept geometry. Capacity, connections and load transfer require engineering design.</p></details>';
 }else if(tool==='select'||tool==='orbit'){
  html+='<div class="button-row">'+action('top','Plan view')+action('carriage','Carriage-house example')+'</div>';
 }
 html+='<details class="inspector-section" data-floor-objects><summary>Objects on Floor '+level+'</summary><div class="object-list">';
 for(const [kind,list] of [['room',floor().rooms],['wall',floor().walls],['column',floor().columns],['zone',floor().zones],['support',getFloorSupports(project(),level)]]){
  for(const item of list)html+='<button data-select="'+esc(item.id)+'" data-kind="'+(kind==='wall'&&item.source==='exterior'?'exterior':kind)+'" aria-pressed="'+(item.id===selection?.id)+'">'+esc(kind==='support'?supportName(item):item.name??(kind==='column'?'Column':(item.source==='exterior'?'Exterior · ':'' )+types[item.construction]))+'</button>';
 }
 html+='</div></details>';
 if(inspection==='house')html+='<section class="inspector-section"><h3>Inspect this house</h3><details><summary>Physical panels & joints</summary><div class="object-list">'+current().built.model.pieces.map(p=>'<button data-locate="'+esc(p.id)+'">'+esc(partNames[p.application]??'Panel')+' · '+esc(p.id)+'</button>').join('')+'</div></details></section>';
 $('inspectorBody').innerHTML=html;scheduleViewport();
}
function openDrawer(name){if(name!=='review')showLimits=false;if(name==='settings')axisTouched=false;drawer=name;renderDrawer();document.querySelectorAll('[data-drawer]').forEach(b=>b.setAttribute('aria-expanded',String(b.dataset.drawer===name)));$('drawer').hidden=!name;renderRecommendation();scheduleViewport();}
function renderDrawer(){
 if(!drawer||!session)return;
 $('drawerTitle').textContent={settings:'Building settings',review:'Review & alternatives',quantities:'Material quantities',files:'Save & files'}[drawer];
 $('drawerBody').innerHTML=drawer==='settings'?settingsHTML():drawer==='review'?reviewHTML():drawer==='quantities'?quantitiesHTML():filesHTML();
}
function settingsHTML(){
 const s=project().shell,r=project().requirements,ply={TL300S:'3-ply · 4.125 in',TL500S:'5-ply · 6.875 in',TL700S:'7-ply · 9.625 in'};
 return '<form data-form="settings"><section class="setting-section"><h3>Size & floors</h3><div class="field-grid">'+field('length','Length',s.length)+field('width','Width',s.width)+select('stories','Occupied floors',{'1':'1 floor','2':'2 floors','3':'3 floors','4':'4 floors'},s.storyHeights.length)+select('units','Dimension display',{feet:'Feet & inches',inches:'Inches'},units)+s.storyHeights.map((v,i)=>field('height'+i,'Floor '+(i+1)+' clear height',v)).join('')+'</div>'+unitHelp()+'<p class="field-help">New floors use the top floor’s clear height. Removing a floor with interior work is rejected.</p></section><section class="setting-section"><h3>Roof & panels</h3><div class="field-grid">'+select('roof','Roof',{gable:'Gable',shed:'Shed',flat:'Flat',hip:'Hip'},s.roof)+input('pitch','Pitch / 12',s.pitch,'type="number" min="0" max="18" step="any"')+select('ridge','Roof reference axis',{length:'Length',width:'Width'},s.ridge)+select('floorAxis','Floor panel direction',{length:'Length',width:'Width'},s.floorAxis)+field('eave','Eave overhang',s.eaveOverhang)+field('rake','Rake overhang',s.rakeOverhang)+select('wallPly','Wall CLT',ply,s.wallPly)+select('floorPly','Floor CLT',ply,s.floorPly)+select('roofPly','Roof CLT',ply,s.roofPly)+'</div></section><section class="setting-section"><h3>Requirements</h3><div class="field-stack">'+input('minArea','Minimum occupied footprint (ft²)',r.minAreaFt2,'type="number" min="0" step="any"')+checkbox('lockFootprint','Lock footprint',r.lockFootprint)+checkbox('lockLength','Lock length',r.lockLength??false)+checkbox('lockWidth','Lock width',r.lockWidth??false)+(r.minLegacyFootprintAreaFt2!==undefined?input('legacyMinimum','Imported minimum footprint (ft²)',r.minLegacyFootprintAreaFt2,'type="number" min="0" step="any"'):'')+'</div></section><section class="setting-section"><h3>End recesses & balconies</h3><p class="field-help">Ends follow the roof reference axis. The roof stays over a recessed end. Access flags do not cut door openings.</p>'+['front','back'].map(end=>'<details'+(s.recess[end]?' open':'')+'><summary>'+end[0].toUpperCase()+end.slice(1)+' end</summary><div class="field-stack">'+checkbox(end+'Enabled','Enable recess',!!s.recess[end])+field(end+'Depth','Recess depth',s.recess[end]?.depth??24)+checkbox(end+'Partial','Limit to part of the end',!!s.recess[end]?.segment)+field(end+'Start','Segment start',s.recess[end]?.segment?.start??0)+field(end+'Width','Segment width',s.recess[end]?.segment?.width??(s.ridge==='length'?s.width:s.length)/2)+select(end+'Balcony','Balcony floor',{'0':'No retained balcony',...Object.fromEntries(s.storyHeights.map((_,i)=>[String(i+1),'Floor '+(i+1)]).filter(([v])=>v!=='1'))},s.recess[end]?.balconyFloor??0)+checkbox(end+'Access','Flag access for design review',s.recess[end]?.accessRequired??false)+'</div></details>').join('')+'</section><details class="setting-section"><summary>Joints & cutting</summary><div class="field-grid">'+select('joint','Side-edge joint',{butt:'Butt',half_lap:'Half lap',recessed_spline:'Recessed spline'},s.joint)+input('kerf','Saw width (in)',s.kerf)+input('gap','Spline panel gap (in)',s.splinePanelGap)+input('spline','Plywood thickness (in; blank if unknown)',s.splineThickness??'')+'</div></details><div class="settings-actions">'+submit('Apply building settings')+'</div></form><section class="setting-section"><h3>Footprint shape</h3><p class="field-help">Shape changes preserve valid interior work. Conflicting changes are rejected.</p><div class="button-row">'+['rectangle','l','stepped'].map(k=>'<button data-shape="'+k+'">'+({rectangle:'Rectangle',l:'L-shaped',stepped:'Stepped'}[k])+'</button>').join('')+'</div></section><section class="setting-section"><h3>Inspect the current house</h3><p class="field-help">See the complete roof, panels, supports and joints in this same model. The editing floor remains independent.</p>'+action('inspect-house','Inspect this house')+'</section><details><summary>Optional separate legacy workbench</summary><p class="field-help">The legacy workbench opens its own saved study. Current house inspection is available above.</p><a href="/visualizer/legacy.html" target="_blank" rel="noopener">Open separate legacy workbench</a></details>';
}
function findings(){return [...new Map([...(current().built.findings??[]),...(analysis?.findings??[])].map(f=>[f.id,f])).values()];}
function displayedFindings(){return comparison&&comparisonView==='candidate'?(comparison.built.candidate.findings??[]):findings();}
function renderReviewCount(){if(session){const count=findings().filter(f=>f.severity==='required').length;$('reviewCount').textContent=count?' '+count:'';$('reviewCount').title=count+' issues requiring attention';}}
function availableProposals(){return [...new Map([...(analysis?.proposals??[]),...(stockRepair?[stockRepair]:[])].map(p=>[p.id,p])).values()];}
function stockFitIssue(){const count=current().built.model.bad?.length??0;return count?num(count,0)+' panel'+(count===1?' does':'s do')+' not fit available stock':'';}
function chooseLiveProposal(){
 if(!analysis||analysis.signature!==builderSignature(project()))return null;
 const visible=attention.visible().filter(p=>isBuilderProposalCurrent(project(),p)),ids=concernIds.length?concernIds:selection?[selection.id]:recentEdit?.ids??[];
 const openIntent=ids.some(id=>{const w=project().architecture.floors.flatMap(f=>f.walls).find(w=>w.id===id);return ['beam_posts','beam_clt'].includes(w?.construction)||w?.segments?.some(s=>['beam_posts','beam_clt'].includes(s.construction));});
 const boundaries=visible.filter(p=>{if(p.descriptor?.kind!=='boundary'||!p.descriptor.levels?.includes(selection?.level??level))return false;const benefit=p.presentation?.liveEligible===true;return benefit&&(p.descriptor.construction==='clt'||openIntent);});
 return boundaries.find(p=>p.descriptor.wallIds?.some(id=>ids.includes(id)))??(stockFitIssue()&&stockRepair?visible.find(p=>p.id===stockRepair.id):null)??null;
}
function ensureFocusedAnalysis(){
 if(analysisBusy||!selection||!['wall','exterior'].includes(selection.kind)||!analysis)return;
 const key=builderSignature(project())+':'+selection.id;if(requestedContextKey===key||analysis.proposals.some(p=>p.descriptor?.kind==='boundary'&&p.descriptor.wallIds?.includes(selection.id)))return;
 requestedContextKey=key;const captured=pendingCorrection,state=current(),eligible=captured&&captured.revision===state.revision&&captured.signature===builderSignature(state.project);if(!eligible)pendingCorrection=null;scheduleAnalysis({auto:Boolean(eligible)});
}
function refreshSpatial(){
 if(!canvas||!session)return;
 liveProposal=chooseLiveProposal();if(concernIds.length&&liveProposal&&!/^(Panels adjusted|Fix applied)/.test(activity))activity='';const p=liveProposal,key=p?analysis.signature+':'+p.id:'';
 if(key!==suggestionKey){suggestionKey=key;suggestion=null;if(p)try{suggestion=compareBuilderProjects(project(),p.project,catalog,joints);}catch(e){analysisError='Preview unavailable: '+e.message;}}
 canvas.setFindings(displayedFindings(),{affectedIds:p?.affectedIds??p?.changedIds??[]});canvas.setSuggestion(suggestion?.candidate??null,{changedIds:p?.descriptor?.kind==='boundary'?p.descriptor.wallIds:suggestion?.changedIds??[]});
 $('spatialLegend').hidden=true;
}
function showConcern({objectId,findingIds,selection:next}){
 concernIds=[objectId];focusedIds=[objectId];if(next){selection=next;level=canvas.getState().level;$('floorSelect').value=String(level);updateViewLabel();}
 refreshSpatial();renderRecommendation();ensureFocusedAnalysis();setInspector(false);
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
function proposalHTML(p){
 return '<details class="review-item"><summary>'+esc(p.presentation?.title??plain(p.title))+'</summary><p>'+esc(p.presentation?.summary??plain(p.reason).split(/(?<=[.!?])\s+/)[0])+'</p><div class="button-row"><button data-compare="'+esc(p.id)+'">'+(p.presentation?.liveEligible?'Preview fix':'Preview option')+'</button></div><p class="field-help">'+esc(p.presentation?.tradeoff??'')+'</p><details><summary>Reason & tradeoffs</summary>'+proposalEvidence(p)+'</details></details>';
}
function reviewHTML(){
 let html='<p class="metrics-note">Concept model · capacity, connections and prices need design.</p>';
 if(comparison)html+='<details class="inspector-section"><summary>Current fix · details</summary>'+proposalEvidence(comparison.proposal)+deltaHTML(comparison.built.deltas)+'</details>';
 html+='<details class="inspector-section"><summary>All alternatives ('+availableProposals().length+')</summary><p role="status">'+(analysisBusy?'Updating…':analysisError?esc(analysisError):'Optional architecture changes require your choice.')+'</p>'+availableProposals().map(proposalHTML).join('')+'</details>';
 const all=findings(),global=all.filter(f=>f.scope==='global'),local=all.filter(f=>f.scope!=='global');
 html+='<section class="inspector-section"><h3>Local concerns · '+local.length+'</h3>'+local.map(f=>'<details class="review-item"><summary>'+esc(f.presentation?.summary??plain(f.title))+'</summary><p>'+esc(plain(f.message))+'</p>'+([...new Set(f.objectIds??[])].filter(id=>locateObject(id)).map(id=>'<button data-concern="'+esc(id)+'">Locate</button>').join(''))+'<details class="provenance"><summary>Evidence</summary>'+provenanceHTML(f.provenance)+'</details></details>').join('')+'</section>';
 html+='<details class="inspector-section" data-engineering-assumptions'+(showLimits?' open':'')+'><summary>Engineering assumptions · '+global.length+'</summary>'+global.map(f=>'<details class="review-item"'+(showLimits?' open':'')+'><summary>'+esc(plain(f.title))+'</summary><p>'+esc(plain(f.message))+'</p>'+provenanceHTML(f.provenance)+'</details>').join('')+'</details>';
 return html;
}
function quantitiesHTML(){
 const q=current().built.quantities;
 const row=(label,value)=>'<div class="quantity-row"><span>'+label+'</span><strong>'+value+'</strong></div>';
 return '<p class="metrics-note">Quantities come from the current physical model. Framing and timber are accounted separately from CLT.</p><section class="setting-section"><h3>CLT</h3>'+row('Pieces',num(q.clt.pieceCount,0))+row('Stock panels',q.clt.takeoffComplete?num(q.clt.stockCount,0):'Incomplete — '+q.clt.unassignedPieceIds.length+' unassigned')+row('Installed area',num(q.clt.installedFt2)+' ft²')+row('Physical volume',num(q.clt.physicalVolumeIn3/1728)+' ft³')+row('Stock cut count',num(q.clt.cutCount,0))+'</section><section class="setting-section"><h3>Framed partitions</h3>'+row('Gross face area',num(q.framing.partitionAreaFt2)+' ft²')+row('Studs / plates',q.framing.studCount+' / '+q.framing.plateCount)+row('Member volume',num(q.framing.volumeIn3/1728)+' ft³')+'</section><section class="setting-section"><h3>Beams & posts</h3>'+row('Beams / posts',q.timber.beamCount+' / '+q.timber.postCount)+row('Member volume',num(q.timber.volumeIn3/1728)+' ft³')+'</section><p class="metrics-note">Framing sections, beam sections and post spacing are concept assumptions. Timber procurement, fasteners, openings, waste allowances and prices remain unknown.</p><div class="button-row">'+action('download-quantities','Download quantities JSON')+action('download-csv','Download quantities CSV')+'</div>';
}
function filesHTML(){
 return '<p class="lead-note">Your working draft saves locally after every valid edit. Keep a portable file for backup or another computer.</p><div class="button-row">'+action('export','Download house JSON','class="primary"')+action('import','Import house JSON')+'</div><section class="setting-section"><h3>Named alternatives</h3><form data-form="variant">'+input('name','Alternative name','', 'required maxlength="120" placeholder="e.g. Carriage house — original"')+submit('Save current house')+'</form><div class="stack">'+store.listVariants().map(v=>'<div class="variant-item"><strong>'+esc(v.name)+'</strong><div class="button-row"><button data-restore="'+esc(v.id)+'">Restore</button><button data-export-variant="'+esc(v.id)+'">Download</button><button data-remove-variant="'+esc(v.id)+'" class="danger">Remove</button></div></div>').join('')+'</div></section><section class="setting-section"><h3>Start a study</h3><p class="field-help">These replace the working draft. Undo restores it; named alternatives remain.</p><div class="button-row">'+action('new','New house')+action('carriage','Load carriage-house example')+'</div></section>'+(project().migrationNotes?.length?'<details><summary>Imported design notes</summary>'+project().migrationNotes.map(n=>'<p class="field-help">'+esc(n)+'</p>').join('')+'</details>':'');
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
 const d=p.deltas;if(!d)return '';const count=(n,name)=>(n>0?'+':'')+num(n,0)+' '+name+(Math.abs(n)===1?'':'s');
 let stock=d.unassignedCount<0?num(-d.unassignedCount,0)+' panels now fit stock':d.stockCount===null?'Stock fit incomplete':d.stockCount!==0?count(d.stockCount,'stock panel'):d.purchasedCltVolumeIn3<0?num(-d.purchasedCltVolumeIn3/1728,1)+' ft³ less CLT':d.maxFloorPanelCutLengthIn<0?'Longest blank '+dim(d.after.maxFloorPanelCutLengthIn):'Stock unchanged';
 if(d.cutCount)stock+=' · '+count(d.cutCount,'cut');
 const members=d.beamCount||d.postCount?[d.beamCount?count(d.beamCount,'beam'):'',d.postCount?count(d.postCount,'post'):''].filter(Boolean).join(' · '):'Members unchanged';
 const area=roomOutlineText(p)+(d.roomAreaFt2?' · '+(d.roomAreaFt2>0?'+':'')+num(d.roomAreaFt2)+' ft² gross area':'');
 return '<span>'+esc(stock)+'</span><span>'+esc(members)+'</span><span>'+esc(area)+'</span>';
}
function renderRecommendation(){
 if(!session)return;const p=comparison?.proposal??liveProposal,live=$('recommendation');live.hidden=false;
 const status=analysisError,issue=stockFitIssue(),issueLabel=comparison&&comparisonView==='candidate'&&issue?'Current house · '+issue:issue;
 let html='<div class="assistance-heading"><span class="live-dot"></span><strong>Live</strong><label class="sr-only" for="layoutMode">Panel layout</label><select id="layoutMode" aria-label="Floor panel direction" title="Updates panel direction after edits. Keeps rooms and walls; Undo restores changes"><option value="auto"'+(automaticLayout?' selected':'')+'>Auto direction</option><option value="fixed"'+(!automaticLayout?' selected':'')+'>Fixed direction</option></select></div>';
 if(p){
  html+='<div class="live-fix"><strong role="status">'+esc(issueLabel||activity||(p.presentation?.title??plain(p.title)))+'</strong><span>'+esc((activity?(p.presentation?.title??plain(p.title))+' · ':'')+(p.presentation?.summary?.replace('less modeled framing','less framed wall area')??plain(p.reason).split(/(?<=[.!?])\s+/)[0]))+'</span><div class="live-deltas">'+compactDeltas(p)+'</div></div>';
  html+='<div class="live-actions">'+(comparison?'<div class="compare-switch">'+['baseline','candidate','ghost'].map(v=>'<button data-compare-view="'+v+'" aria-pressed="'+(comparisonView===v)+'">'+({baseline:'Original',candidate:'Proposed',ghost:'Overlay'}[v])+'</button>').join('')+'</div>':'<button data-compare="'+esc(p.id)+'">A/B</button>')+'<button class="primary" data-action="apply-proposal">'+esc(p.presentation?.actionLabel??'Use fix')+'</button><button data-action="save-proposal">Save</button><button data-action="fix-details">Details</button>'+(comparison?action('cancel-compare','×','aria-label="Close comparison"'):'<button data-snooze="'+esc(p.id)+'" title="Later">Later</button><button data-dismiss="'+esc(p.id)+'" aria-label="Dismiss fix">×</button>')+'</div>';
 }else html+='<div class="live-status" role="status">'+esc(stockFitIssue()||activity||(analysisBusy?'Updating panels…':status||'Panel layout current'))+'</div><button class="text-button" data-action="open-review">Details</button>';
 live.innerHTML=html;scheduleAttentionWake();
}
function startComparison(id){
 pendingCorrection=null;const p=availableProposals().find(p=>p.id===id);if(!isBuilderProposalCurrent(project(),p))throw Error('This fix is stale. Wait for the current analysis.');
 comparison={proposal:p,built:compareBuilderProjects(project(),p.project,catalog,joints)};comparisonView='ghost';showComparison('ghost');openDrawer(null);renderRecommendation();
}
function showComparison(view){
 if(!comparison)return;comparisonView=view;const b=view==='candidate'?comparison.built.candidate:comparison.built.baseline;
 canvas.setProject(b.project,b);canvas.setFloor(level,{lowerContext:$('lowerContext').checked});canvas.setSelection(selection);canvas.setFindings(displayedFindings(),{affectedIds:comparison.proposal.affectedIds??[]});
 canvas.setComparison(view==='ghost'?comparison.built.candidate:null,{changedIds:comparison.proposal.descriptor?.kind==='boundary'?comparison.proposal.descriptor.wallIds:comparison.built.changedIds,active:true});canvas.setTool(tool);
 $('comparisonBadge').hidden=false;$('comparisonBadge').textContent=view==='candidate'?'Proposed':view==='ghost'?'Proposed overlay':'Original';$('canvasHelp').textContent=toolHelp[tool];renderRecommendation();renderDrawer();
}
function download(name,value,mime='application/json'){
 const blob=new Blob([typeof value==='string'?value:JSON.stringify(value,null,2)],{type:mime}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);announce('Downloaded '+name);
}
function carriage(){
 let p=createBuilderProject({...copy(defaults),storyHeights:[108,108],recess:{front:{depth:24,segment:null,balconyFloor:2,accessRequired:true},back:null}});
 for(const c of [{type:'addRoom',level:1,a:[48,24],b:[168,96],name:'Workshop'},{type:'addZone',level:1,a:[192,24],b:[312,180],name:'Open garage'},{type:'addRoom',level:2,a:[48,24],b:[168,108],name:'Living'},{type:'addRoom',level:2,a:[168,24],b:[288,108],name:'Bedroom'}])p=applyBuilderCommand(p,c);
 return p;
}
function submitForm(form){
 const o=object(),f=form.dataset.form,at={level:selection?.level??level,id:o?.id};
 if(comparison&&f!=='variant')cancelComparison();
 if(f==='draw'){
  const a=[dValue(form,'ax'),dValue(form,'ay')],c=tool==='column'?{type:'addColumn',level,point:a}:{type:tool==='room'?'addRoom':tool==='zone'?'addZone':'addWall',level,a,b:[dValue(form,'bx'),dValue(form,'by')]};
  if(form.elements.namedItem('name'))c.name=form.elements.namedItem('name').value;
  command(c);announce('Added '+tool);return;
 }
 if(f==='variant'){store.saveVariant(form.elements.name.value,project());renderDrawer();announce('Saved named alternative');return;}
 if(f==='wall'){updateObject('setWall',{bearing:form.elements.bearing.value,locked:form.elements.locked.checked});return;}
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
 if(f==='room'){updateObject('setRoom',{name:form.elements.name.value,minAreaFt2:nValue(form,'minimum'),locked:form.elements.locked.checked});return;}
 if(f==='zone'){updateObject('setZone',{name:form.elements.name.value,minHeadroomIn:form.elements.headroom.value.trim()?dValue(form,'headroom'):null,locked:form.elements.locked.checked});return;}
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
  s=resizeFootprint(s,{length:dValue(form,'length'),width:dValue(form,'width')});
  const eligible=!axisTouched&&s.floorAxis===project().shell.floorAxis;edited(()=>session.configure(s,r),{auto:eligible});axisTouched=false;return;
 }
}
import * as footprintAPI from './footprint.mjs';
function handleAction(name){
 if(name==='clear-selection'){selectObject(null);return;}
 if(name==='top'){canvas.setPreset('top');return;}
 if(name==='exact-entry'){setInspector(true);const form=$('inspectorBody').querySelector('[data-form=draw]');if(form){form.closest('details').open=true;form.scrollIntoView({block:'nearest'});form.elements.ax.focus();}return;}
 if(name==='open-review'){showLimits=false;openDrawer('review');return;}
 if(name==='open-limits'){showLimits=true;openDrawer('review');$('drawerBody').querySelector('[data-engineering-assumptions]')?.scrollIntoView({block:'nearest'});return;}
 if(name==='inspect-house'){setInspection('house');openDrawer(null);setTool('select');setInspector(true);return;}
 if(name==='cancel-compare'){cancelComparison();canvas.setTool(tool);sync({save:false,analyze:false});renderRecommendation();return;}
 if(name==='apply-proposal'){const p=comparison?.proposal??liveProposal;if(!p)throw Error('Choose a fix first.');edited(()=>session.applyProposal(p));canvas.setTool(tool);activity=(p.descriptor?.kind==='boundary'?({clt:'CLT wall',beam_posts:'Beams + posts',beam_clt:'Beam + CLT ends'}[p.descriptor.construction]??'Proposal')+' applied · Undo restores wall':'Proposal applied · Undo restores original');renderRecommendation();announce(activity);return;}
 if(name==='save-proposal'){const p=comparison?.proposal??liveProposal;if(!p||!isBuilderProposalCurrent(project(),p))throw Error('Choose a current fix first.');store.saveVariant(p.presentation?.title??p.title,p.project);announce('Saved alternative; working house unchanged.');return;}
 if(name==='fix-details'){const p=comparison?.proposal??liveProposal;if(!p)return;$('fixEvidence').hidden=!$('fixEvidence').hidden;$('fixEvidence').innerHTML='<div class="button-row"><strong>'+esc(p.presentation?.title??p.title)+'</strong>'+action('close-evidence','×','aria-label="Close fix details"')+'</div>'+proposalEvidence(p);return;}
 if(name==='close-evidence'){$('fixEvidence').hidden=true;return;}
 if(name==='export'){download('sterling-house.json',serializeBuilderProject(project()));return;}
 if(name==='import'){$('importFile').click();return;}
 if(name==='download-quantities'){download('sterling-material-review.json',{project:project(),quantities:current().built.quantities,findings:findings(),structuralApproval:false});return;}
 if(name==='download-csv'){const q=current().built.quantities,rows=[['Quantity','Value','Unit'],['CLT pieces',q.clt.pieceCount,'count'],['CLT stock panels',q.clt.takeoffComplete?q.clt.stockCount:'UNAVAILABLE','count'],['CLT physical volume',q.clt.physicalVolumeIn3,'in3'],['Framed partition face area',q.framing.partitionAreaFt2,'ft2'],['Timber volume',q.timber.volumeIn3,'in3'],['Beams',q.timber.beamCount,'count'],['Posts',q.timber.postCount,'count'],['Structural approval',false,'']];download('sterling-quantities.csv',rows.map(r=>r.join(',')).join('\n'),'text/csv');return;}
 if(name==='new'||name==='carriage'){selection=null;level=1;edited(()=>session.replace(name==='new'?createBuilderProject():carriage()));canvas.fit();setTool('select');return;}
 if(name==='delete'){if(!selection)throw Error('Select an object first.');if(selection.kind==='part')throw Error('Physical panels are inspected here; edit their building settings or owning assembly.');command({type:selection.kind==='support'?'removeSupport':'remove',level:selection.level??level,id:selection.id});return;}
}
document.addEventListener('submit',event=>{if(event.target.matches('[data-form]')){event.preventDefault();guard(()=>submitForm(event.target));}});
document.addEventListener('click',event=>guard(()=>{
 const b=event.target.closest('button');if(!b||!session)return;
 if(b.dataset.tool){if(comparison)handleAction('cancel-compare');setTool(b.dataset.tool);}
 if(b.dataset.preset)canvas.setPreset(b.dataset.preset);
 if(b.dataset.inspection)setInspection(b.dataset.inspection);
 if(b.dataset.drawer)openDrawer(drawer===b.dataset.drawer?null:b.dataset.drawer);
 if(b.dataset.select){if(comparison)cancelComparison();selectObject(locateObject(b.dataset.select));refreshSpatial();renderRecommendation();}
 if(b.dataset.concern){const next=locateObject(b.dataset.concern);if(next){openDrawer(null);canvas.focusSelection(next);showConcern({objectId:next.id,findingIds:findings().filter(f=>f.objectIds?.includes(next.id)).map(f=>f.id),selection:next});}}
 if(b.dataset.locate){const next=locateObject(b.dataset.locate);if(!next)throw Error('This review location is no longer in the current house.');if(next.kind==='part'&&inspection!=='house')setInspection('house');openDrawer(null);selectObject(next,{focus:true});announce('Located '+b.dataset.locate+' in the current house.');}
 if(b.dataset.action)handleAction(b.dataset.action);
 if(b.dataset.construction){command({type:'setWall',level:selection.level??level,id:selection.id,patch:{construction:b.dataset.construction}});}
 if(b.dataset.shape)command({type:'setShell',shell:footprintPreset(project().shell,b.dataset.shape)});
 if(b.dataset.compare)startComparison(b.dataset.compare);
 if(b.dataset.compareView)showComparison(b.dataset.compareView);
 if(b.dataset.dismiss){attention.dismiss(b.dataset.dismiss);saveAttention();refreshSpatial();renderRecommendation();announce('Unchanged proposal dismissed. Its review concerns remain visible.');}
 if(b.dataset.snooze){attention.snooze(b.dataset.snooze);saveAttention();refreshSpatial();renderRecommendation();announce('Proposal quiet for five minutes. Its review concerns remain visible.');}
 if(b.dataset.restore){selection=null;edited(()=>session.replace(store.restoreVariant(b.dataset.restore)));announce('Restored named house');}
 if(b.dataset.exportVariant)download('sterling-alternative.json',serializeBuilderProject(store.restoreVariant(b.dataset.exportVariant)));
 if(b.dataset.removeVariant){store.removeVariant(b.dataset.removeVariant);renderDrawer();}
}));
$('undo').onclick=()=>guard(()=>edited(()=>session.undo()));$('redo').onclick=()=>guard(()=>edited(()=>session.redo()));
$('fitView').onclick=()=>canvas?.fit();$('drawerClose').onclick=()=>openDrawer(null);$('errorClose').onclick=()=>{$('errorBanner').hidden=true;};
$('inspectorToggle').onclick=()=>setInspector(document.body.classList.contains('no-inspector'));$('inspectorClose').onclick=()=>setInspector(false);
$('floorSelect').onchange=()=>guard(()=>{level=Number($('floorSelect').value);selection=null;canvas.setFloor(level,{lowerContext:$('lowerContext').checked});canvas.setSelection(null);concernIds=[];focusedIds=[];updateViewLabel();renderInspector();refreshSpatial();renderRecommendation();if(comparison)showComparison(comparisonView);});
$('lowerContext').onchange=()=>canvas?.setFloor(level,{lowerContext:$('lowerContext').checked});
$('viewPreset').onchange=()=>{if($('viewPreset').value)canvas?.setPreset($('viewPreset').value);$('viewPreset').value='';};
for(const id of ['snapEnabled','snapGrid'])$(id).onchange=()=>canvas?.setSnap({enabled:$('snapEnabled').checked,grid:Number($('snapGrid').value)});
document.querySelector('[data-tool="column"]').addEventListener('dragstart',event=>{
 if(!session){event.preventDefault();return;}
 if(comparison)cancelComparison();
 if(inspection==='house')setInspection('floor',{fit:false});
 event.dataTransfer.setData('application/x-sterling-tool','column');event.dataTransfer.effectAllowed='copy';announce('Drag the column into the house. Invalid positions leave the model unchanged.');
});
document.addEventListener('change',e=>{
 if(e.target.id==='layoutMode'){automaticLayout=e.target.value==='auto';if(!automaticLayout)pendingCorrection=null;try{localStorage.setItem('sterling-builder-auto-panels',String(automaticLayout));}catch{}renderRecommendation();}
 if(e.target.name==='floorAxis'){axisTouched=true;pendingCorrection=null;}
 if(e.target.name==='units'){
  const previous=units,next=e.target.value,form=e.target.form;
  // Convert visible dimensional inputs before changing the interpretation.
  for(const field of form.querySelectorAll('input[autocomplete="off"]'))try{const inches=previous==='inches'?parseInches(field.value):parseArchitectural(field.value);field.value=next==='inches'?String(inches):formatArchitecturalInput(inches);}catch{}
  units=next;renderInspector();
 }
});
document.addEventListener('pointerdown',e=>{if(e.target.name==='floorAxis'){axisTouched=true;pendingCorrection=null;}});
document.addEventListener('keydown',e=>{if(e.target.name==='floorAxis'&&['ArrowUp','ArrowDown','Enter',' '].includes(e.key)){axisTouched=true;pendingCorrection=null;}});
$('importFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{if(file.size>10_000_000)throw Error('Choose a house JSON file under 10 MB.');const p=parseBuilderProject(await file.text());selection=null;edited(()=>session.replace(p));canvas.fit();announce('Imported house');}catch(err){error(err,'Import could not be completed');}finally{e.target.value='';}
};
document.addEventListener('keydown',e=>{
 if(e.target.closest('input,select,textarea,[contenteditable]'))return;
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();guard(()=>edited(()=>e.shiftKey?session.redo():session.undo()));return;}
 if(e.key==='Enter'&&['room','wall','column','zone'].includes(tool)){e.preventDefault();handleAction('exact-entry');return;}
 if(e.key==='Escape'){if(comparison)handleAction('cancel-compare');openDrawer(null);$('errorBanner').hidden=true;return;}
 const keys={v:'select',r:'room',w:'wall',c:'column',k:'zone',o:'orbit'};
 if(keys[e.key.toLowerCase()]&&!e.metaKey&&!e.ctrlKey){e.preventDefault();if(comparison)handleAction('cancel-compare');setTool(keys[e.key.toLowerCase()]);}
});
async function init(){
 [catalog,joints]=await Promise.all([fetch('/data/panels.json').then(r=>{if(!r.ok)throw Error('Panel catalog is unavailable');return r.json();}).then(v=>v.records),fetch('/visualizer/joints.json').then(r=>{if(!r.ok)throw Error('Joint source data is unavailable');return r.json();})]);
 let recovery;
 try{store=createBuilderStore();recovery=store.load();if(recovery.status==='unavailable')throw Error(recovery.message);}
 catch(e){storageAvailable=false;const memory=new Map();store=createBuilderStore({storage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v)}});recovery=store.load();error(e,'Local saving unavailable');}
 attention=createRecommendationSession({state:recovery.attention});
 try{automaticLayout=localStorage.getItem('sterling-builder-auto-panels')!=='false';}catch{}
 session=createBuilderSession(recovery.project??createBuilderProject(),catalog,joints);
 canvas=await createBuilderCanvas($('builderCanvas'),{
  onSelect:next=>{if(comparison)cancelComparison();selection=next;const canvasLevel=canvas.getState().level;if(level!==canvasLevel){level=canvasLevel;$('floorSelect').value=String(level);}renderInspector();if(next)setInspector(true);updateViewLabel();focusedIds=next?[next.id]:[];refreshSpatial();renderRecommendation();ensureFocusedAnalysis();},
  onFinding:showConcern,
  onCommand:c=>guard(()=>command(c)),
  onError:e=>{const p=canvas?.getState().preview,raw=e.message??String(e);if(p?.valid===false&&p.message===raw){$('errorBanner').hidden=true;$('previewStatus').hidden=true;announce(humanFailure(raw));return;}error(e);},
  onPreview:p=>{$('previewStatus').hidden=!p||p.valid===false;$('previewStatus').classList.toggle('invalid',p?.valid===false);if(p)$('previewStatus').textContent=p.valid?(p.dimensions?.areaFt2?num(p.dimensions.areaFt2)+' ft² · release to place':'Release to apply · Escape cancels'):p.message;},
  onViewChange:()=>updateViewLabel()
 });
 const resizeObserver=new ResizeObserver(scheduleViewport);for(const node of [$('builderCanvas'),$('inspector'),$('drawer'),document.querySelector('.builder-workspace')])resizeObserver.observe(node);
 window.addEventListener('resize',()=>{renderRecommendation();scheduleViewport();});document.addEventListener('visibilitychange',()=>{if(!document.hidden){renderRecommendation();scheduleViewport();}});
 sync({save:false});setTool('select');$('loading').hidden=true;
 $('saveStatus').textContent=recovery.project?'Restored local draft':storageAvailable?'Ready · edits save locally':'Memory only · export to keep';
 if(['invalid','recovered'].includes(recovery.status))error(recovery.message,'Draft recovery');
 setInspector(false);
}
init().catch(e=>{error(e,'Could not open the house');$('loading').innerHTML='<strong>House could not be opened</strong><p>'+esc(e.message)+'</p><button onclick="location.reload()">Try again</button>';});
window.addEventListener('pagehide',()=>{clearTimeout(errorTimer);clearTimeout(analysisTimer);clearTimeout(attentionTimer);cancelAnimationFrame(viewportFrame);worker?.terminate();canvas?.dispose();});
