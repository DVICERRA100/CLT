import {comparisonPlanGeometry,supportPlanSvg,roofShapeSvg} from './comparison-preview.mjs';
import {footprintAreaIn2} from './footprint.mjs';
export {roofShapeSvg};

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const finite=Number.isFinite;
const rounded=(value,digits=1)=>finite(value)?new Intl.NumberFormat('en-US',{maximumFractionDigits:digits}).format(value):'Unknown';
const signed=(value,digits=0)=>finite(value)?`${value>0?'+':''}${rounded(value,digits)}`:'Unknown';
const dimension=value=>finite(value)?`${rounded(value/12,1)} ft`:'Unknown';
const message=item=>typeof item==='string'?item:item?.message??'';
const signature=snapshot=>JSON.stringify({state:snapshot?.state,intent:snapshot?.intent});
const quantities=c=>c.quantities??c;
const commonRows=raw=>Object.entries(quantities(raw)).filter(([key,value])=>typeof value==='number'||value===null).map(([key,value])=>[key,value===null?'Unknown':String(value)]);
const baselineQuantity=(baseline,key)=>quantities(baseline??{})[key];
const recommendedIndex=items=>{const explicit=items.findIndex(c=>c.recommended===true);return explicit>=0?explicit:Math.max(0,items.findIndex(c=>c.applicable!==false));};
const supportCounts=values=>({walls:values.filter(a=>a.kind==='bearing_wall').length,beams:values.filter(a=>a.kind==='beam_columns').length,posts:values.reduce((n,a)=>n+(a.columns?.length??0),0)});
const countDescription=counts=>[counts.walls?`${counts.walls} support ${counts.walls===1?'wall':'walls'}`:null,counts.beams?`${counts.beams} beam ${counts.beams===1?'line':'lines'}`:null,counts.posts?`${counts.posts} ${counts.posts===1?'post':'posts'}`:null].filter(Boolean).join(', ');

export function comparisonCandidateSummary(raw,{kind,baseline,index=0,formatDimension=dimension}={}){
 const q=quantities(raw),g=raw.geometry??{},stock=q.stockCount,currentStock=baselineQuantity(baseline,'stockCount');
 if(kind==='efficiency'){
  const area=raw.state?footprintAreaIn2(raw.state)/144:raw.length*raw.width/144;
  const currentArea=baseline?.state?footprintAreaIn2(baseline.state)/144:baseline?.length*baseline?.width/144;
  const areaDelta=finite(area)&&finite(currentArea)?area-currentArea:null;
  const savings=finite(stock)&&finite(currentStock)?currentStock-stock:null;
  const utilization=q.volumeUtilization;
  return {title:raw.title??(index===0?'Best found within your limits':index===1?'Another material tradeoff':'Alternative footprint'),
   description:`${formatDimension(raw.state?.length??raw.length)} × ${formatDimension(raw.state?.width??raw.width)}`,
   facts:[{label:savings===null?'Stock panels':savings<0?'More stock panels':'Stock panels saved',value:savings===null?rounded(stock,0):rounded(Math.abs(savings),0)},
    {label:'Footprint change',value:areaDelta===null?'Unknown':`${signed(areaDelta,0)} ft²`},
    {label:'CLT volume used',value:finite(utilization)?`${rounded(utilization*100,0)}%`:'Unknown'}],
   scope:raw.replacementScope?.description??'Apply changes only the permitted dimensions and panel-layout choices shown in details.',
   details:[['Length',String(raw.state?.length??raw.length)],['Width',String(raw.state?.width??raw.width)],['Footprint area, ft²',String(area)],...commonRows(raw)]};
 }
 if(kind==='combined'){
  const assemblies=raw.state?.supportLayout?.assemblies??[],current=baseline?.state?.supportLayout?.assemblies??[];
  const proposed=supportCounts(assemblies),existing=supportCounts(current);
  const candidateArea=raw.state?footprintAreaIn2(raw.state)/144:raw.length*raw.width/144;
  const baselineArea=baseline?.state?footprintAreaIn2(baseline.state)/144:baseline?.length*baseline?.width/144;
  const intrusion=(g.totalOccupiedAreaIn2??raw.occupiedAreaIn2??assemblies.reduce((n,a)=>n+(a.kind==='bearing_wall'?(a.end-a.start)*({TL300S:4.125,TL500S:6.875,TL700S:9.625}[a.layup]??0):(a.columns??[]).reduce((sum,c)=>sum+c.width*c.depth,0)),0))/144;
  const supportDescription=countDescription(proposed)||'No interior supports';
  const sameSupports=JSON.stringify(assemblies)===JSON.stringify(current),noNew=raw.noNewSupports===true||raw.supportMode==='existing'||raw.supportPattern==='existing'||sameSupports;
  const title=raw.title??(noNew?'House with your current supports':proposed.walls?'House with support walls':'House with beams and posts');
  const delta=finite(stock)&&finite(currentStock)?stock-currentStock:null;
  const timber=(q.glulamVolumeIn3??0)+(q.genericTimberVolumeIn3??0),existingTimber=(baselineQuantity(baseline,'glulamVolumeIn3')??0)+(baselineQuantity(baseline,'genericTimberVolumeIn3')??0);
  const addedTimber=finite(raw.addedGlulamVolumeIn3)&&finite(raw.addedGenericTimberVolumeIn3)?raw.addedGlulamVolumeIn3+raw.addedGenericTimberVolumeIn3:timber-existingTimber;
  const addedWall=raw.addedBearingWallCltVolumeIn3??(q.bearingWallCltVolumeIn3??0)-(baselineQuantity(baseline,'bearingWallCltVolumeIn3')??0);
  const materialChange=`${signed(addedTimber/1728,1)} ft³ timber · ${signed(addedWall/1728,1)} ft³ support-wall CLT`;
  const houseSize=`${formatDimension(raw.state?.length??raw.length)} × ${formatDimension(raw.state?.width??raw.width)}`;
  return {title,description:`${houseSize} · ${raw.state?.storyHeights?.length??'—'} occupied floors · ${supportDescription}`,materialChange,
   facts:[{label:delta===null?'Final CLT stock panels':'Final stock-panel change',value:delta===null?rounded(stock,0):`${signed(delta,0)}${finite(stock)?` (${rounded(stock,0)} total)`:''}`},
    {label:'Footprint change',value:finite(candidateArea)&&finite(baselineArea)?`${signed(candidateArea-baselineArea,0)} ft²`:'Unknown'},
    {label:'Walls and posts occupy',value:`${rounded(intrusion,1)} ft² across occupied floors`}],
   scope:noNew?`Uses ${houseSize} and keeps your current interior supports. Undo restores the previous house.`:`Uses ${houseSize}. Replaces all existing support walls, beams and posts under the roof and every upper floor with ${supportDescription}. Undo restores the previous house.`,
   details:[['CLT volume used',finite(q.volumeUtilization)?`${q.volumeUtilization*100}%`:'Unknown'],['Support-wall change',String(proposed.walls-existing.walls)],['Beam-line change',String(proposed.beams-existing.beams)],['Post change',String(proposed.posts-existing.posts)],['Added timber, in³',String(addedTimber)],['Engineering source status',raw.structural?.status??'NOT_EVALUATED'],['Structural approval','false'],...(g.targetSummaries??[]).flatMap(target=>[[`${target.supportedFloor==='roof'?'Roof':`Floor ${target.supportedFloor}`} panel clear span, in`,String(target.maxPanelClearSpanIn??'Unknown')],[`${target.supportedFloor==='roof'?'Roof':`Floor ${target.supportedFloor}`} panel cut length, in`,String(target.maxPanelCutLengthIn??'Unknown')],[`${target.supportedFloor==='roof'?'Roof':`Floor ${target.supportedFloor}`} missing-bearing bays`,String(target.missingBearingBayCount??'Unknown')]]),...commonRows(raw)]};
 }
 const target=raw.replacementScope?.supportedFloor??g.supportedFloor,posts=g.columnCount??raw.state?.supportLayout?.assemblies.filter(a=>a.supportedFloor===target).reduce((n,a)=>n+(a.columns?.length??0),0);
 const walls=raw.state?.supportLayout?.assemblies.filter(a=>a.supportedFloor===target&&a.kind==='bearing_wall')??[];
 const wallLength=walls.reduce((n,a)=>n+a.end-a.start,0)/12;
 const names={'central-wall':'Support walls','central-beam':'Beams and posts','beam-grid':'Beam and post grid'};
 const title=raw.title??names[raw.id]??String(raw.label??'Support concept').replace(/columns/gi,'posts').replace(/CLT bearing wall/gi,'support wall').replace(/bearing wall/gi,'support wall');
 const stockDelta=finite(stock)&&finite(currentStock)?stock-currentStock:null;
 return {title,description:target==='roof'?'Under the roof':`Under Floor ${target??'—'}`,
  facts:[{label:'Room intrusion',value:walls.length?`${rounded(wallLength,0)} ft of wall`:`${rounded(posts,0)} posts`},
   {label:stockDelta===null?'CLT stock panels':'Stock-panel change',value:stockDelta===null?rounded(stock,0):signed(stockDelta,0)},
   {label:'Open floor area',value:finite(g.openAreaIn2)?`${rounded(g.openAreaIn2/144,0)} ft²`:'Unknown'}],
  scope:target==='roof'?`Replaces interior supports throughout the house with ${countDescription(supportCounts(raw.state?.supportLayout?.assemblies??[]))||'this wall and post arrangement'}. Undo restores the previous house.`:`Replaces supports below ${target===2?'Floor 2':`Floors 2 through ${target??'—'}`}. Higher-floor and roof supports stay as they are. Undo restores the previous house.`,
  details:[['Panel clear span, in',String(g.maxPanelClearSpanIn??'Unknown')],['Panel cut length, in',String(g.maxPanelCutLengthIn??'Unknown')],['Manual span target, in',String(g.manualTargetBayIn??'Unknown')],['Beam bays',compactBeamBays(g.beamClearSpansIn??[])],['Posts',String(posts??'Unknown')],['Engineering source status',raw.structural?.status??'NOT_EVALUATED'],['Structural approval','false'],...commonRows(raw)]};
}

export function compactBeamBays(values){
 if(!values.length)return 'Unknown';
 const grouped=new Map();for(const value of values){const key=finite(value)?String(value):'Unknown';grouped.set(key,(grouped.get(key)??0)+1);}
 return [...grouped].map(([value,count])=>`${count} ${count===1?'bay':'equal bays'} at ${value==='Unknown'?value:`${value} in`}`).join('; ');
}

export function comparisonReviewDetails(raw,{kind,summary}={}){
 const q=quantities(raw),s=raw.state??{},g=raw.geometry??{};
 const volume=value=>finite(value)?`${rounded(value/1728,1)} ft³`:'Unknown';
 const stock=finite(q.stockCount)?`${rounded(q.stockCount,0)} panels`:'Unknown';
 const intrusion=g.totalOccupiedAreaIn2??raw.occupiedAreaIn2??g.occupiedAreaIn2;
 const rows=[['Purchased CLT',`${stock} · ${volume(q.purchasedCltVolumeIn3)}`],['CLT in the house',volume(q.demandedCltVolumeIn3??q.installedCltVolumeIn3)],
  ['CLT material used',finite(q.volumeUtilization)?`${rounded(q.volumeUtilization*100,0)}%`:'Unknown'],
  ['Beam and post timber',finite(q.supportMemberVolumeIn3)?volume(q.supportMemberVolumeIn3):finite(q.glulamVolumeIn3)&&finite(q.genericTimberVolumeIn3)?volume(q.glulamVolumeIn3+q.genericTimberVolumeIn3):'Unknown'],
  ['Potential reusable offcuts',volume(q.potentialOffcutVolumeIn3)],
  ['Walls and posts occupy',finite(intrusion)?`${rounded(intrusion/144,1)} ft²${kind==='combined'?' across occupied floors':''}`:summary?.facts?.find(f=>f.label==='Walls and posts occupy'||f.label==='Room intrusion')?.value??'Unknown']];
 const needs=['Confirm project loads and suitable panel, beam and post sizes.','Design floor and roof bearing, joints and member connections.','Check the supports between floors and design the foundations.'];
 if(s.recess?.front?.balconyFloor||s.recess?.back?.balconyFloor)needs.push('Design balcony support, guards and weather protection.');
 if((raw.conflicts??[]).length)needs.push(`Resolve ${raw.conflicts.length} recorded layout ${raw.conflicts.length===1?'conflict':'conflicts'} before using this option.`);
 if(q.completeStockFit===false)needs.push(`Find catalog panels for ${rounded(q.unassignedCount,0)} remaining pieces.`);
 return {rows,needs};
}

function detailMarkup(raw,summary,kind){
 const review=comparisonReviewDetails(raw,{kind,summary}),precise=`<dl class="comparison-exact">${summary.details.map(([label,value])=>`<dt>${escape(label)}</dt><dd>${escape(value)}</dd>`).join('')}</dl>`;
 const notes=[...(raw.conflicts??[]),...(raw.unresolved??[]),...(raw.assumptions??[]),...(raw.structural?.reasons??[])].map(message).filter(Boolean);
 const data={state:raw.state,quantities:quantities(raw),replacementScope:raw.replacementScope,structural:raw.structural,structuralApproval:raw.structuralApproval??false};
 return `<details class="comparison-review-details"><summary>Materials and engineering review</summary><dl class="comparison-review-facts">${review.rows.map(([label,value])=>`<dt>${escape(label)}</dt><dd>${escape(value)}</dd>`).join('')}</dl><p class="comparison-detail-definition">Material used compares finished CLT with purchased CLT. Offcuts are separate potential leftovers.</p><p class="comparison-review-title">Engineering review needed</p><ul class="comparison-review-needs">${review.needs.map(note=>`<li>${escape(note)}</li>`).join('')}</ul><details class="comparison-technical-details"><summary>Technical data: exact values and source notes</summary><p>For detailed review or export. Summary values above are rounded; this data retains exact inputs, quantities, identifiers and source status.</p>${precise}<details><summary>Candidate inputs and quantities as JSON</summary><pre>${escape(JSON.stringify(data,null,2))}</pre></details><details><summary>Full source and geometry notes</summary>${[...new Set(notes)].map(note=>`<p>${escape(note)}</p>`).join('')}</details></details></details>`;
}

export function comparisonCardsMarkup({kind,candidates=[],baseline,state,supportedFloor,formatDimension,actionRole}={}){
 const items=candidates.slice(0,3),recommended=recommendedIndex(items);
 return items.map((raw,index)=>{
  const summary=comparisonCandidateSummary(raw,{kind,baseline,index,formatDimension});
  const candidateState=raw.state??state,planGeometry=['supports','combined'].includes(kind)?comparisonPlanGeometry({state:candidateState,model:raw.model,solids:raw.solids,geometry:raw.geometry,supportedFloor:raw.planTarget??raw.supportedFloor??raw.replacementScope?.supportedFloor??supportedFloor}):null;
  const plan=planGeometry?supportPlanSvg({plan:planGeometry,selected:index===recommended}):'';
  const planCaption=planGeometry?`Floor ${planGeometry.ownerFloorNumber} plan · below ${planGeometry.target==='roof'?'the roof':`Floor ${planGeometry.target}`}`:'';
  const attribute=actionRole??(kind==='supports'?'support':'layout');
  const blocker=raw.applicable===false?`<p class="comparison-conflict">${escape(message(raw.conflicts?.[0])||'This option conflicts with the current design. Review details.')}</p>`:'';
  const combined=kind==='combined',applyLabel=combined?'Use this house layout':kind==='supports'?'Use this support concept':'Use these dimensions';
  return `<article class="comparison-card${index===recommended?' is-recommended is-selected':''}" data-comparison-index="${index}" tabindex="0"><header><span class="comparison-role">${index===recommended?'Recommended for review':`Alternative ${index===0?1:index}`}</span><h3>${escape(summary.title)}</h3><p>${escape(summary.description)}</p></header>${plan}${plan?`<p class="comparison-plan-caption">${escape(planCaption)}</p><p class="comparison-plan-legend"><span class="wall-key">Wall</span><span class="beam-key">Beam overhead</span><span class="post-key">Post</span><span class="zone-key">Keep open</span><span class="balcony-key">Balcony</span></p>`:''}<dl class="comparison-facts">${summary.facts.map(f=>`<div><dt>${escape(f.label)}</dt><dd>${escape(f.value)}</dd></div>`).join('')}</dl>${summary.materialChange?`<p class="comparison-material-change">Material change: ${escape(summary.materialChange)}</p>`:''}${blocker}${kind!=='efficiency'?'<p class="comparison-engineering">Engineering review needed</p>':''}<div class="comparison-actions"><button type="button" data-${attribute}-preview="${index}"${combined?` data-combined-preview="${index}"`:''} data-comparison-preview="${index}">Preview</button><button type="button" class="${index===recommended?'primary':''}" data-${attribute}-apply="${index}"${combined?` data-combined-apply="${index}"`:''} data-comparison-apply="${index}"${raw.applicable===false?' disabled':''}>${applyLabel}</button></div><p class="comparison-scope">${escape(summary.scope)}</p>${detailMarkup(raw,summary,kind)}</article>`;
 }).join('');
}

/** Inline cards with explicit, keyboard-accessible reversible live previews.
 * The application owns evaluation, canonical Apply and edit invalidation.
 */
export function createComparisonUI({host,getSnapshot=()=>({}),onPreview,onReturn,onApply,formatDimension}={}){
 if(!host||!host.ownerDocument)throw Error('Comparison cards need a DOM host.');
 const document=host.ownerDocument;
 if(!document.querySelector('link[data-comparison-styles]')){const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('./comparison-ui.css',import.meta.url).href;link.dataset.comparisonStyles='';document.head.append(link);}
 let config=null,candidates=[],selectedIndex=null,previewIndex=null,snapshot=null,epoch=0,pending=false,disposed=false,comparisonSignature=null;
 const adapted=index=>({...(candidates[index]??{}),id:candidates[index]?.id??`${config?.kind}-${index}`,index,raw:candidates[index]});
 function select(index){selectedIndex=index;host.querySelectorAll('[data-comparison-index]').forEach(card=>{const active=Number(card.dataset.comparisonIndex)===index;card.classList.toggle('is-selected',active);card.querySelector('.comparison-plan')?.classList.toggle('is-selected',active);});}
 function banner(text){const node=host.querySelector('[data-comparison-banner]');if(!node)return;node.hidden=previewIndex===null&&!text;node.innerHTML=text?`<span>${escape(text)}</span>`:previewIndex===null?'':`<span><b>Preview</b> · ${escape(comparisonCandidateSummary(candidates[previewIndex],{kind:config.kind,index:previewIndex}).title)} · saved design unchanged</span><button type="button" data-comparison-return>Return to design</button>`;}
 function end(reason='return'){
  epoch++;const previous=snapshot;snapshot=null;previewIndex=null;pending=false;
  if(previous)onReturn?.(previous,reason);banner();return Boolean(previous);
 }
 async function preview(index){
  if(disposed||!candidates[index])return false;select(index);
  if(signature(getSnapshot())!==comparisonSignature){invalidate('The design changed. Compare again.');return false;}
  snapshot??=getSnapshot();previewIndex=index;pending=true;const token=++epoch;banner();
  try{await onPreview?.(adapted(index),snapshot);if(token!==epoch)return false;if(signature(getSnapshot())!==signature(snapshot)){invalidate('The design changed. Compare again.');return false;}pending=false;banner();return true;}
  catch(error){if(token===epoch){end('preview_failed');banner(`Preview could not open: ${error.message}`);}return false;}
 }
 async function apply(index){
  if(disposed||!candidates[index]||candidates[index].applicable===false)return false;
  if(signature(getSnapshot())!==comparisonSignature){invalidate('The design changed. Compare again.');return false;}
  const candidate=adapted(index);end('apply');select(index);
  try{return await onApply?.(candidate);}catch(error){banner(`Could not apply: ${error.message}`);return false;}
 }
 function invalidate(reason='The design changed. Compare again.') {end('invalidated');config=null;candidates=[];selectedIndex=null;host.innerHTML='';if(reason){const p=document.createElement('p');p.className='comparison-empty';p.textContent=reason;host.append(p);}}
 function open(next){end('comparison_changed');config=next;candidates=(next.candidates??[]).slice(0,3);comparisonSignature=signature(getSnapshot());selectedIndex=null;host.classList.add('comparison-ui');host.innerHTML=`${next.title?`<h2>${escape(next.title)}</h2>`:''}${next.status?`<p class="comparison-status">${escape(next.status)}</p>`:''}<div class="comparison-cards">${comparisonCardsMarkup({...next,candidates,formatDimension})}</div><div class="comparison-preview-banner" data-comparison-banner role="status" hidden></div>`;if(!candidates.length){const p=document.createElement('p');p.className='comparison-empty';p.textContent='No applicable improvement was found within these limits. Keep the current design or adjust the brief.';host.append(p);}else select(recommendedIndex(candidates));return api;}
 const click=event=>{const button=event.target.closest('button');if(!button||!host.contains(button))return;if(button.hasAttribute('data-comparison-return')){event.stopPropagation();end();}else if(button.hasAttribute('data-comparison-preview')){event.stopPropagation();preview(Number(button.dataset.comparisonPreview));}else if(button.hasAttribute('data-comparison-apply')){event.stopPropagation();apply(Number(button.dataset.comparisonApply));}};
 const key=event=>{if(event.key==='Escape'&&snapshot){event.preventDefault();event.stopPropagation();end('escape');}};
 const focus=event=>{const card=event.target.closest('[data-comparison-index]');if(card)select(Number(card.dataset.comparisonIndex));};
 host.addEventListener('click',click);host.addEventListener('keydown',key);host.addEventListener('focusin',focus);
 const api={open,render:open,invalidate,returnToDesign:()=>end(),preview,apply,getState:()=>({kind:config?.kind??null,candidateCount:Math.min(candidates.length,3),selectedIndex,previewIndex,pending,active:previewIndex!==null}),dispose(){end('dispose');disposed=true;host.removeEventListener('click',click);host.removeEventListener('keydown',key);host.removeEventListener('focusin',focus);host.innerHTML='';}};
 return api;
}
